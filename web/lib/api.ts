// 서버와 주고받는 모든 통신 (모바일 앱의 api.ts 와 같은 규칙)
export type Phase = 'queued' | 'toc' | 'crawl' | 'render' | 'merge' | 'done';
export type DriveState = { status: 'idle' | 'uploading' | 'done' | 'error'; message?: string; link?: string; file_id?: string; name?: string };
export type JobStatus = {
  id: string;
  status: 'queued' | 'collecting' | 'running' | 'done' | 'error' | 'cancelled';
  phase: Phase;
  phase_label: string;
  done: number;
  total: number;
  message: string;
  book_title: string;
  output_name: string;
  logs: string[];
  failed: { title: string; reason: string }[];
  failed_count: number;
  drive: DriveState;
  item_codes?: string; // 목차 순서대로 글자 1개씩: o=받음 f=실패 w=받는 중 p=대기
  pdf?: { name: string; size: number; pages: number };
};
export type TocItem = { id: string; title: string; depth: number };
export type TocList = { title: string; items: TocItem[] };
export type JobConfig = { book_url: string; output_name: string; max_pages: number; delay_sec: number; include_toc: boolean; include_images: boolean; relay?: boolean };
export type Folder = { id: string; name: string };
export type FolderList = { id: string; name: string; folders: Folder[] };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function normalizeBase(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
}

function detailText(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) return String((detail[0] as { msg?: string })?.msg ?? '').replace(/^Value error, /, '');
  return '';
}

export class Api {
  base: string;
  key: string;
  constructor(base: string, key: string) {
    this.base = normalizeBase(base);
    this.key = key.trim();
  }

  private async req<T>(path: string, opts: { method?: string; body?: unknown; timeout?: number } = {}): Promise<T> {
    if (!this.base) throw new ApiError(0, '서버 주소를 먼저 입력해 주세요.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout ?? 30000);
    try {
      const res = await fetch(this.base + path, {
        method: opts.method ?? 'GET',
        headers: { 'X-API-Key': this.key, 'Content-Type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data: any = null;
      try { data = JSON.parse(text); } catch { /* JSON 이 아닌 응답 */ }
      if (!res.ok) throw new ApiError(res.status, detailText(data?.detail) || `서버 오류(${res.status})`);
      return data as T;
    } catch (e: any) {
      if (e instanceof ApiError) throw e;
      if (e?.name === 'AbortError')
        throw new ApiError(0, '서버 응답이 없습니다. 무료 서버는 잠들어 있다가 깨어나는 데 1분쯤 걸릴 수 있으니 잠시 뒤 다시 눌러 주세요.');
      throw new ApiError(0, '서버에 연결할 수 없습니다. 서버 주소와 인터넷 연결을 확인해 주세요. (서버가 https 주소인지도 확인)');
    } finally {
      clearTimeout(timer);
    }
  }

  health() { return this.req<{ ok: boolean; version: string; google_configured: boolean }>('/health', { timeout: 70000 }); }
  ping() { return this.req<{ ok: boolean; google_configured: boolean }>('/ping', { timeout: 70000 }); }
  createJob(cfg: JobConfig) { return this.req<{ id: string }>('/jobs', { method: 'POST', body: cfg, timeout: 70000 }); }
  getToc(id: string) { return this.req<TocList>(`/jobs/${id}/toc`); }
  getJob(id: string) { return this.req<JobStatus>(`/jobs/${id}`); }
  cancelJob(id: string) { return this.req<{ ok: boolean }>(`/jobs/${id}`, { method: 'DELETE' }); }

  // PDF 를 받아 브라우저 다운로드로 저장 (받은 파일을 메모리에 두었다가 저장 창으로 넘김)
  async downloadPdf(id: string, fileName: string, onProgress: (written: number, total: number) => void): Promise<string> {
    const ascii = fileName.replace(/[^\w.\-]+/g, '_');
    const safe = /^_*\.pdf$/i.test(ascii) || !ascii ? `wikidocs_${id}.pdf` : ascii;
    let res: Response;
    try {
      res = await fetch(`${this.base}/jobs/${id}/pdf`, { headers: { 'X-API-Key': this.key } });
    } catch {
      throw new ApiError(0, 'PDF 를 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }
    if (!res.ok) throw new ApiError(res.status, 'PDF 를 내려받지 못했습니다. 다시 시도해 주세요.');
    const total = Number(res.headers.get('content-length') || 0);
    const chunks: Uint8Array[] = [];
    let got = 0;
    const reader = res.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); got += value.length; onProgress(got, total); }
      }
    } else {
      chunks.push(new Uint8Array(await res.arrayBuffer()));
    }
    const blob = new Blob(chunks as BlobPart[], { type: 'application/pdf' });
    return URL.createObjectURL(blob) + '#' + encodeURIComponent(safe);
  }

  googleStart() { return this.req<{ session_id: string; url: string }>('/auth/google/start', { method: 'POST' }); }
  googleSession(sid: string) { return this.req<{ signed_in: boolean; email: string }>(`/auth/session/${encodeURIComponent(sid)}`); }
  googleLogout(sid: string) { return this.req<{ ok: boolean }>(`/auth/session/${encodeURIComponent(sid)}`, { method: 'DELETE' }); }
  folders(sid: string, parent: string) { return this.req<FolderList>(`/drive/folders?session=${encodeURIComponent(sid)}&parent=${encodeURIComponent(parent)}`); }
  uploadToDrive(jobId: string, sid: string, folderId: string) {
    return this.req<DriveState>(`/jobs/${jobId}/drive`, { method: 'POST', body: { session_id: sid, folder_id: folderId } });
  }
}

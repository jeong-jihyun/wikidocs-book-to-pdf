// 서버와 주고받는 모든 통신이 이 파일에 모여 있습니다.
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export type Phase = 'queued' | 'toc' | 'crawl' | 'render' | 'merge' | 'done';
export type DriveState = {
  status: 'idle' | 'uploading' | 'done' | 'error';
  message?: string;
  link?: string;
  file_id?: string;
  name?: string;
};
export type JobStatus = {
  id: string;
  status: 'collecting' | 'queued' | 'running' | 'done' | 'error' | 'cancelled';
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
export type JobConfig = {
  book_url: string;
  output_name: string;
  max_pages: number;
  delay_sec: number;
  include_toc: boolean;
  include_images: boolean;
  relay?: boolean; // true = 폰이 위키독스 페이지를 받아 서버로 보냄
};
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
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string };
    return (first?.msg ?? '').replace(/^Value error, /, '');
  }
  return '';
}

export class Api {
  base: string;
  key: string;
  constructor(base: string, key: string) {
    this.base = normalizeBase(base);
    this.key = key.trim();
  }

  private async req<T>(
    path: string,
    opts: { method?: string; body?: unknown; timeout?: number; fresh?: boolean } = {},
  ): Promise<T> {
    if (!this.base) throw new ApiError(0, '서버 주소를 먼저 입력해 주세요.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout ?? 30000);
    try {
      const res = await fetch(this.base + path, {
        method: opts.method ?? 'GET',
        // fresh: 다시 보낼 때는 이전 연결을 끊고(Connection: close) 새 연결로 보냄
        headers: { 'X-API-Key': this.key, 'Content-Type': 'application/json', ...(opts.fresh ? { Connection: 'close', 'Cache-Control': 'no-store' } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        /* JSON 이 아닌 응답 */
      }
      if (!res.ok) {
        throw new ApiError(res.status, detailText(data?.detail) || `서버 오류(${res.status})`);
      }
      return data as T;
    } catch (e: any) {
      if (e instanceof ApiError) throw e;
      if (e?.name === 'AbortError') {
        throw new ApiError(0, '서버 응답이 없습니다. 무료 서버는 잠들어 있다가 깨어나는 데 1분쯤 걸릴 수 있으니 잠시 뒤 다시 눌러 주세요.');
      }
      throw new ApiError(0, '서버에 연결할 수 없습니다. 서버 주소와 인터넷 연결을 확인해 주세요.');
    } finally {
      clearTimeout(timer);
    }
  }

  // 서버가 살아있는지 + API 키가 맞는지
  health() {
    return this.req<{ ok: boolean; version: string; google_configured: boolean }>('/health', { timeout: 70000 });
  }
  ping() {
    return this.req<{ ok: boolean; google_configured: boolean }>('/ping', { timeout: 70000 });
  }

  // 2~4단계: 설정값을 보내 변환을 시작하고, 진행 상황을 읽음
  createJob(cfg: JobConfig) {
    return this.req<{ id: string }>('/jobs', { method: 'POST', body: cfg, timeout: 70000 });
  }
  // 폰이 위키독스에서 받은 페이지를 서버로 전달 (서버가 위키독스에 직접 접속하지 못할 때)
  relayToc(id: string, html: string) {
    return this.req<{ title: string; items: { id: string; title: string; url: string }[] }>(
      `/jobs/${id}/relay/toc`, { method: 'POST', body: { html_b64: toBase64Utf8(html) }, timeout: 60000 });
  }
  relayPage(id: string, pageId: string, html: string, error = '', fresh = false) {
    return this.req<{ ok: boolean }>(`/jobs/${id}/relay/page`, {
      method: 'POST', body: { id: pageId, html_b64: toBase64Utf8(html), error }, timeout: 60000, fresh });
  }
  relayFinish(id: string) {
    return this.req<{ ok: boolean }>(`/jobs/${id}/relay/finish`, { method: 'POST', timeout: 60000 });
  }
  relayAbort(id: string, message: string) {
    return this.req<{ ok: boolean }>(`/jobs/${id}/relay/abort`, { method: 'POST', body: { message }, timeout: 30000 });
  }
  getToc(id: string) {
    return this.req<TocList>(`/jobs/${id}/toc`);
  }
  getJob(id: string) {
    return this.req<JobStatus>(`/jobs/${id}`);
  }
  cancelJob(id: string) {
    return this.req<{ ok: boolean }>(`/jobs/${id}`, { method: 'DELETE' });
  }

  // 5단계: 완성된 PDF 를 폰으로 내려받기 (받은 파일의 경로를 돌려줌)
  async downloadPdf(
    id: string,
    fileName: string,
    onProgress: (written: number, total: number) => void,
  ): Promise<string> {
    const ascii = fileName.replace(/[^\w.\-]+/g, '_');
    const safe = /^_*\.pdf$/i.test(ascii) || !ascii ? `wikidocs_${id}.pdf` : ascii;
    if (Platform.OS === 'web') {
      // 웹: 파일 시스템이 없으므로 받은 내용을 메모리(blob)에 두고 브라우저 다운로드로 넘김
      const res = await fetch(`${this.base}/jobs/${id}/pdf`, { headers: { 'X-API-Key': this.key } });
      if (!res.ok) throw new ApiError(res.status, 'PDF 를 내려받지 못했습니다. 다시 시도해 주세요.');
      const total = Number(res.headers.get('content-length') || 0);
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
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
    const dest = (FileSystem.cacheDirectory ?? '') + safe;
    const task = FileSystem.createDownloadResumable(
      `${this.base}/jobs/${id}/pdf`,
      dest,
      { headers: { 'X-API-Key': this.key } },
      (p) => onProgress(p.totalBytesWritten, p.totalBytesExpectedToWrite),
    );
    const r = await task.downloadAsync();
    if (!r || r.status !== 200) {
      throw new ApiError(r?.status ?? 0, 'PDF 를 내려받지 못했습니다. 다시 시도해 주세요.');
    }
    return r.uri;
  }

  // 6단계: 구글 로그인, 폴더 고르기, 드라이브에 저장
  googleStart() {
    return this.req<{ session_id: string; url: string }>('/auth/google/start', { method: 'POST' });
  }
  googleSession(sid: string) {
    return this.req<{ signed_in: boolean; email: string }>(`/auth/session/${encodeURIComponent(sid)}`);
  }
  googleLogout(sid: string) {
    return this.req<{ ok: boolean }>(`/auth/session/${encodeURIComponent(sid)}`, { method: 'DELETE' });
  }
  folders(sid: string, parent: string) {
    return this.req<FolderList>(
      `/drive/folders?session=${encodeURIComponent(sid)}&parent=${encodeURIComponent(parent)}`,
    );
  }
  uploadToDrive(jobId: string, sid: string, folderId: string) {
    return this.req<DriveState>(`/jobs/${jobId}/drive`, {
      method: 'POST',
      body: { session_id: sid, folder_id: folderId },
    });
  }
}


// 글자(UTF-8)를 base64 로 바꿉니다. 코드 예제 같은 글자가 서버 앞단 방화벽에 걸려 403 이 나는 것을 막기 위해
// 위키독스 페이지는 이 형태로 감싸서 보냅니다. (앱 환경에 btoa/Buffer 가 없어도 동작하도록 직접 구현)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64Utf8(text: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out.push(B64[a >> 2], B64[((a & 3) << 4) | ((b ?? 0) >> 4)],
      b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)],
      c === undefined ? '=' : B64[c & 63]);
  }
  return out.join('');
}

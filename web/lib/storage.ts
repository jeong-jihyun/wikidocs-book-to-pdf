export type Settings = {
  serverUrl: string;
  apiKey: string;
  bookUrl: string;
  outputName: string;
  maxPages: string;
  delaySec: string;
  includeToc: boolean;
  includeImages: boolean;
  googleSession: string;
  googleEmail: string;
  driveFolderId: string;
  driveFolderName: string;
  lastJobId: string;
  maxPagesFixed?: boolean;
};

export const DEFAULTS: Settings = {
  serverUrl: '',
  apiKey: '',
  bookUrl: 'https://wikidocs.net/book/17550',
  outputName: 'wikidocs_book.pdf',
  maxPages: '0', // 0 = 전체
  delaySec: '1',
  includeToc: true,
  includeImages: true,
  googleSession: '',
  googleEmail: '',
  driveFolderId: '',
  driveFolderName: '',
  lastJobId: '',
};

// 모바일 앱과 같은 키 이름. 이 브라우저 안에만 저장됩니다(서버로 보내지 않음).
const KEY = 'settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = { ...DEFAULTS, ...JSON.parse(raw) };
    // 예전 기본값 5(시험용)가 저장돼 있으면 한 번만 전체(0)로 되돌림
    if (!v.maxPagesFixed) { if (v.maxPages === '5') v.maxPages = '0'; v.maxPagesFixed = true; }
    return v;
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 실패는 사용에 지장 없음 */ }
}

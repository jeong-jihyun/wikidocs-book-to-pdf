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
};

export const DEFAULTS: Settings = {
  serverUrl: '',
  apiKey: '',
  bookUrl: 'https://wikidocs.net/book/17550',
  outputName: 'wikidocs_book.pdf',
  maxPages: '5',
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
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 실패는 사용에 지장 없음 */ }
}

import AsyncStorage from '@react-native-async-storage/async-storage';

export type Settings = {
  serverUrl: string;
  apiKey: string;
  bookUrl: string;
  outputName: string;
  maxPages: string; // 입력칸은 글자로 다루고, 보낼 때 숫자로 바꿈
  delaySec: string;
  includeToc: boolean;
  includeImages: boolean;
  googleSession: string; // 서버가 준 로그인 번호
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
  maxPages: '0', // 0 = 전체 (시험해 볼 때만 작은 수를 넣음)
  delaySec: '1',
  includeToc: true,
  includeImages: true,
  googleSession: '',
  googleEmail: '',
  driveFolderId: '',
  driveFolderName: '',
  lastJobId: '',
};

const KEY = 'settings.v1';

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = { ...DEFAULTS, ...JSON.parse(raw) };
    // 예전 기본값 5(시험용)가 그대로 저장돼 있으면 한 번만 전체(0)로 되돌림
    if (!v.maxPagesFixed) {
      if (v.maxPages === '5') v.maxPages = '0';
      v.maxPagesFixed = true;
    }
    return v;
  } catch {
    return DEFAULTS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 저장 실패는 화면 사용에 지장 없음 */
  }
}

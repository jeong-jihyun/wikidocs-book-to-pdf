// 폰이 위키독스 페이지를 직접 받아 서버로 보내는 모듈.
// 위키독스가 클라우드 서버 주소를 막아서(403), 막히지 않는 폰의 인터넷으로 받아 옵니다.
// 서버가 하는 일(PDF 만들기)은 그대로이고, '받아오기'만 폰이 맡습니다.
import type { Api } from './api';

const WIKI = 'https://wikidocs.net';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type RelayApi = Pick<Api, 'relayToc' | 'relayPage' | 'relayFinish' | 'relayAbort'>;

const running = new Map<string, { stop: boolean }>();
export const isRelayActive = (jobId: string) => running.has(jobId);
export const stopRelay = (jobId: string) => {
  const r = running.get(jobId);
  if (r) r.stop = true;
};

// 앱에서는 웹뷰(진짜 브라우저 화면)로 페이지를 받습니다. WikiWebViewHost 가 이 함수를 등록해 줍니다.
// 등록이 없으면(예: 컴퓨터에서 시험) 일반 요청(fetch)으로 받습니다.
export type WikiLoader = (url: string, asText?: boolean, fresh?: number) => Promise<string>;
let loader: WikiLoader | null = null;
export const setWikiLoader = (l: WikiLoader | null) => {
  loader = l;
};

// 웹뷰 안에서 실행되어, 페이지가 다 그려지면(본문 또는 목차가 나타나면) 내용을 앱으로 보내는 스크립트
export function buildExtractScript(asText: boolean, early = false): string {
  // 위키독스는 처음에 "잠시만 기다리십시오…" 보안 확인 화면을 보여 주고 몇 초 뒤 스스로 통과합니다.
  // 그 화면의 내용을 보내지 않도록, 진짜 본문(또는 목차)이 나타날 때까지 기다립니다. (최대 약 35초, 0.25초마다 확인)
  return `(function(){
  var tries = 0, asText = ${asText ? 'true' : 'false'}, early = ${early ? 'true' : 'false'};
  // early(문서 시작 때 주입): HTML 읽기가 끝나면(DOMContentLoaded) 그림·광고가 다 불러와지기를 기다리지 않고 바로 보냄
  function ready(){ return (!early || document.readyState !== 'loading') && !!document.querySelector('.page-content, .toc-item'); }
  function challenge(){ return /잠시만|Just a moment|Attention Required|Checking your browser/i.test(document.title || ''); }
  function send(){
    if (window.__wdSent) return;
    window.__wdSent = true;
    window.ReactNativeWebView.postMessage(JSON.stringify({
      url: location.href,
      html: asText ? (document.body ? document.body.innerText : '') : document.documentElement.outerHTML
    }));
  }
  function tick(){
    if (window.__wdSent) return;
    tries++;
    // 진단용: 5초마다 지금 보이는 화면의 제목을 앱에 알려 줌 (실패했을 때 원인을 화면에 보여 주기 위해)
    if (tries % 20 === 1) window.ReactNativeWebView.postMessage(JSON.stringify({ status: true, title: (document.title || '').slice(0, 40) }));
    if (asText) { if (early) return; return send(); }
    if (ready() && !challenge()) return send();
    if (tries >= 140) { if (early) return; if (!challenge()) send(); return; }
    setTimeout(tick, 250);
  }
  tick();
})(); true;`;
}

export class WikiFetchError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

async function fetchText(url: string, base: string, asText = false, fresh = 0): Promise<string> {
  if (!url.startsWith(base + '/')) throw new WikiFetchError(0, '위키독스 주소만 받을 수 있습니다.');
  if (loader) return loader(url, asText, fresh);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'Accept-Language': 'ko-KR,ko;q=0.9' } });
    if (res.status === 200) return await res.text();
    if (res.status === 404) throw new WikiFetchError(404, '페이지를 찾을 수 없습니다(404).');
    if (res.status === 401 || res.status === 403)
      throw new WikiFetchError(res.status, `접근이 거부되었습니다(${res.status}). 폰에서도 위키독스가 막혀 있거나 로그인이 필요한 책입니다.`);
    if (res.status === 429) throw new WikiFetchError(429, '요청이 너무 많다는 응답(429)');
    throw new WikiFetchError(res.status, `위키독스 응답 ${res.status}`);
  } catch (e: any) {
    if (e instanceof WikiFetchError) throw e;
    throw new WikiFetchError(0, '위키독스에 접속하지 못했습니다. 폰의 인터넷 연결을 확인해 주세요.');
  } finally {
    clearTimeout(timer);
  }
}

// robots.txt 의 User-agent: * 구역 Disallow 만 확인하는 간단한 검사
export function parseDisallow(robots: string): string[] {
  const out: string[] = [];
  let star = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') star = m[2].trim() === '*';
    else if (k === 'disallow' && star && m[2].trim()) out.push(m[2].trim());
  }
  return out;
}

// 위키독스가 요청을 막으면(403·429·503) 같은 페이지에서 오래 쉬었다가(초) 다시 시도합니다. 건너뛰지 않고 이어서 받습니다.
export const RELAY_TUNING = { cooldownSecs: [60, 120, 180, 300] };
const BLOCKED = (status: number) => status === 403 || status === 429 || status === 503;
// 중간에 중단 요청이 오면 바로 깨어나도록 잘게 쉽니다.
async function sleepUnlessStopped(sec: number, isStopped: () => boolean) {
  for (let t = 0; t < sec && !isStopped(); t += 1) await sleep(Math.min(1, sec - t) * 1000);
}

// 받기에 실패하면: 잠깐 쉬었다가 다시 읽습니다. (최대 3번)
//  · 2번째: 웹뷰의 저장된 임시 파일(캐시)을 지우고
//  · 3번째: 기존 연결(세션·쿠키)을 끊고 완전히 새 웹뷰로 연결
// 404(진짜 없는 페이지)만 다시 해도 소용없으므로 바로 포기합니다.
async function getWithRetry(url: string, base: string, isStopped: () => boolean): Promise<string> {
  let last: WikiFetchError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (isStopped()) throw new WikiFetchError(-1, '중단');
    try {
      return await fetchText(url, base, false, attempt); // 0 보통 · 1 캐시 지우고 · 2 연결(세션)을 끊고 완전히 새로
    } catch (e: any) {
      last = e;
      if (e.status === 404 || e.status === -1) throw e;
      await sleep(e.status === 429 ? 10000 : 2000 * (attempt + 1));
    }
  }
  throw last!;
}

// 서버로 보내기: 일시적인 오류(403·5xx·끊김)는 간격을 늘려 가며 다시 보냅니다. 서버가 작업을 닫았으면 false.
async function sendPage(api: RelayApi, jobId: string, id: string, html: string, error: string): Promise<'ok' | 'closed' | 'failed'> {
  const waits = [0, 3000, 8000, 15000];
  for (const w of waits) {
    if (w) await sleep(w);
    try {
      await api.relayPage(jobId, id, html, error, w > 0); // 다시 보낼 때는 이전 연결을 끊고 새 연결로
      return 'ok';
    } catch (e: any) {
      if (e?.status === 409 || e?.status === 404) return 'closed';
    }
  }
  return 'failed';
}

/**
 * 폰이 책 목차와 모든 페이지를 받아 서버로 보내고, 마지막에 "다 보냈다"고 알립니다.
 * 앱 화면은 서버의 진행률(/jobs/{id})을 그대로 보여 주므로 이 함수는 화면과 무관하게 돕니다.
 */
export async function runRelay(
  api: RelayApi,
  jobId: string,
  bookUrl: string,
  delaySec: number,
  base: string = WIKI,
): Promise<void> {
  // 숨은 웹뷰는 하나뿐이라 동시에 두 작업이 받으면 서로 부딪혀 느려지고(위키독스에 요청도 두 배),
  // 차단 위험도 커집니다. 새 작업을 시작하면 이전에 받던 작업은 멈춥니다.
  for (const [id, r] of running) if (id !== jobId) r.stop = true;
  const state = { stop: false };
  running.set(jobId, state);
  const stopped = () => state.stop;
  const abort = async (msg: string) => {
    try {
      await api.relayAbort(jobId, msg);
    } catch {
      /* 서버가 이미 작업을 닫았을 수 있음 */
    }
  };
  try {
    // 목차를 먼저 받습니다. (예전엔 robots.txt 를 먼저 웹뷰로 열어 화면 전환이 한 번 더 생겨 5초쯤 멈칫했습니다)
    let tocHtml: string;
    try {
      tocHtml = await getWithRetry(bookUrl, base, stopped);
    } catch (e: any) {
      return void (await abort(`책 목차를 폰에서 받지 못했습니다. ${e.message}`));
    }
    // robots.txt 는 서버가 목차를 만드는 동안(아래 relayToc) 같이 확인합니다. 보안 확인은 이미 통과한 뒤라 빠릅니다.
    const robotsP: Promise<string[]> = fetchText(base + '/robots.txt', base, true).then(parseDisallow, () => []);
    const allowed = (url: string, disallow: string[]) => !disallow.some((d) => new URL(url).pathname.startsWith(d));
    const toc = await api.relayToc(jobId, tocHtml);
    const disallow = await robotsP;

    let streak = 0;
    let sending: Promise<'ok' | 'closed' | 'failed'> = Promise.resolve('ok');
    for (const it of toc.items) {
      if (stopped()) return;
      await sleep(Math.max(0.5, delaySec) * 1000);
      let html = '';
      let error = '';
      if (!allowed(it.url, disallow)) {
        error = '사이트의 robots.txt 가 이 주소의 수집을 허용하지 않습니다.';
      } else {
        for (let cool = 0; ; cool++) {
          try {
            html = await getWithRetry(it.url, base, stopped);
            error = '';
            break;
          } catch (e: any) {
            if (e.status === -1) return;
            error = e.message;
            // 차단(403 등)이면 건너뛰지 않고 오래 쉬었다가 같은 페이지부터 다시 — 차단이 풀리길 기다림
            if (BLOCKED(e.status) && cool < RELAY_TUNING.cooldownSecs.length) {
              await sleepUnlessStopped(RELAY_TUNING.cooldownSecs[cool], stopped);
              if (stopped()) return;
              continue;
            }
            break;
          }
        }
      }
      streak = error ? streak + 1 : 0;
      // 연속으로 실패하면 쉬었다가(차단이 풀리길 기다림) 계속합니다. 너무 오래 계속되면(15개) 그때만 멈춥니다.
      if (streak >= 15) return void (await abort(`연속 15개 페이지를 받지 못해 중단합니다. 마지막 사유: ${error}`));
      if (error && streak % 5 === 0) await sleep(20000);
      // 서버로 보내는 동안 기다리지 않고 바로 다음 페이지를 받으러 감 (보내기는 순서대로 하나씩)
      if ((await sending) === 'closed') return;
      sending = (async () => {
        let r = await sendPage(api, jobId, it.id, html, error);
        if (r === 'failed') {
          // 이 페이지는 서버로 보내지 못했습니다. 작은 실패 기록만 보내고 다음 페이지로 넘어갑니다.
          r = await sendPage(api, jobId, it.id, '', '서버로 보내지 못해 건너뜀');
        }
        return r;
      })();
    }
    if ((await sending) === 'closed') return;
    if (!stopped()) await api.relayFinish(jobId);
  } catch (e: any) {
    if (e?.status === 409 || e?.status === 404) return;
    await abort(`폰에서 서버로 보내는 중 오류: ${e?.message ?? e}`);
  } finally {
    running.delete(jobId);
  }
}

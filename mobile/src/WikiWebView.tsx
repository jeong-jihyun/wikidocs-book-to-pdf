// 위키독스 페이지를 받아 오는 '보이지 않는 웹뷰'. 앱 맨 위에 한 번만 붙여 둡니다.
// 위키독스는 서버(클라우드) 주소의 요청을 막으므로, 폰의 진짜 브라우저 화면(웹뷰)으로 열어서 내용을 읽습니다.
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { buildExtractScript, setWikiLoader, WikiFetchError } from './relay';

type Pending = {
  kind: 'nav' | 'fetch';
  fid?: number;
  resolve: (html: string) => void;
  reject: (e: WikiFetchError) => void;
  timer: ReturnType<typeof setTimeout>;
};
type Req = { n: number; uri: string; asText: boolean; fresh: number };

const ALLOWED_HOST = 'wikidocs.net';

export function WikiWebViewHost() {
  const [req, setReq] = useState<Req | null>(null);
  const lastHttp = useRef<{ code: number } | null>(null);
  const lastTitle = useRef('');
  const pending = useRef<Pending | null>(null);
  const counter = useRef(0);
  // 빠른 길: 보안 확인을 통과해 위키독스 페이지가 열려 있는 웹뷰를 그대로 두고,
  // 그 안에서 다음 페이지의 글(HTML)만 바로 요청합니다. 창을 새로 만들지 않고 그림·광고도 받지 않아 훨씬 빠릅니다.
  const web = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const live = useRef(false);

  const settle = (fn: (p: Pending) => void, ok = false) => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    fn(p);
    if (!ok) {
      // 실패하면 웹뷰를 비워 다음에는 새 창으로 엶
      live.current = false;
      setReq(null);
    }
  };

  // 열려 있는 위키독스 페이지 안에서 글만 받아 오기. 막히면(보안 확인·403 등) null 을 돌려주고 보통 방식으로 넘어감
  const fetchInPage = (url: string) =>
    new Promise<string | null>((resolve) => {
      const w = web.current;
      if (!w || !live.current) return resolve(null);
      const fid = ++counter.current;
      const timer = setTimeout(() => {
        if (pending.current?.fid === fid) {
          pending.current = null;
          resolve(null);
        }
      }, 20000);
      pending.current = { kind: 'fetch', fid, resolve: (h) => resolve(h), reject: () => resolve(null), timer };
      w.injectJavaScript(`(function(){
  var done=function(c,t){window.ReactNativeWebView.postMessage(JSON.stringify({fid:${fid},code:c,html:t}));};
  fetch(${JSON.stringify(url)},{credentials:'include',headers:{'Accept':'text/html'}})
    .then(function(r){return r.text().then(function(t){done(r.status,t);});})
    .catch(function(){done(0,'');});
})(); true;`);
    });

  useEffect(() => {
    setWikiLoader(
      async (url, asText = false, fresh = 0) => {
        if (!asText && fresh === 0 && !pending.current) {
          const h = await fetchInPage(url);
          if (h !== null) return h;
        }
        return new Promise<string>((resolve, reject) => {
          if (pending.current) return reject(new WikiFetchError(0, '이전 페이지를 아직 받는 중입니다.'));
          lastHttp.current = null;
          lastTitle.current = '';
          const timer = setTimeout(() => {
            // 보안 확인을 통과하지 못한 채 시간이 끝나면, 그때 받은 오류 코드로 알려 줌
            const h = lastHttp.current;
            settle((p) =>
              p.reject(
                h && (h.code === 401 || h.code === 403)
                  ? new WikiFetchError(h.code, `접근이 거부되었습니다(${h.code}). 로그인이 필요한 책이거나 위키독스가 접속을 막았습니다. [화면: ${lastTitle.current || '없음'}]`)
                  : new WikiFetchError(0, '페이지를 받는 시간이 너무 오래 걸립니다.'),
              ),
            );
          }, 60000);
          live.current = false;
          pending.current = { kind: 'nav', resolve, reject, timer };
          setReq({ n: ++counter.current, uri: url, asText, fresh });
        });
      },
    );
    return () => setWikiLoader(null);
  }, []);

  return (
    // 보안 확인 화면은 화면 크기가 너무 작으면(2x2) 통과되지 않을 수 있어, 보통 폰 화면 크기로 두고 거의 투명하게 뒤에 둡니다.
    <View pointerEvents="none" style={{ position: 'absolute', width: 360, height: 640, opacity: 0.01, left: 0, top: 0 }}>
      {req ? (
        <WebView
          key={req.n}
          ref={(w) => {
            web.current = w;
            if (w && req.fresh >= 1) w.clearCache?.(true);
          }}
          source={{ uri: req.uri }}
          injectedJavaScript={buildExtractScript(req.asText)}
          // 문서가 열리자마자도 본문 도착을 지켜보다가, HTML 읽기가 끝나는 즉시 가져옴 (그림·광고 로딩을 기다리지 않음)
          injectedJavaScriptBeforeContentLoaded={req.asText ? undefined : buildExtractScript(false, true)}
          javaScriptEnabled
          // 다시 읽을 때는 저장된 임시 파일(캐시)을 쓰지 않고 새로 받음
          cacheEnabled={req.fresh < 1}
          cacheMode={req.fresh >= 1 ? 'LOAD_NO_CACHE' : 'LOAD_DEFAULT'}
          // 3번째 시도: 쿠키·저장소가 없는 완전히 새 세션(시크릿 모드)으로 연결
          incognito={req.fresh >= 2}
          domStorageEnabled
          originWhitelist={['https://*']}
          // 위키독스 밖으로 가는 이동(광고·팝업 등)은 막음
          onShouldStartLoadWithRequest={(r) => {
            try {
              const h = new URL(r.url).hostname;
              return h === ALLOWED_HOST || h.endsWith('.cloudflare.com');
            } catch {
              return false;
            }
          }}
          onHttpError={(e) => {
            const { statusCode: code, url } = e.nativeEvent;
            // 위키독스의 보안 확인 화면은 403/503 으로 오고 몇 초 뒤 통과되므로 바로 실패로 보지 않고 기다립니다.
            // (페이지에 딸린 광고·이미지 요청의 오류도 여기로 오므로 무시)
            if (code === 404) {
              try {
                if (new URL(url).pathname === new URL(req.uri).pathname)
                  settle((p) => p.reject(new WikiFetchError(404, '페이지를 찾을 수 없습니다(404).')));
              } catch {
                /* 주소를 읽지 못하면 무시 */
              }
              return;
            }
            lastHttp.current = { code };
          }}
          onError={() =>
            settle((p) => p.reject(new WikiFetchError(0, '위키독스에 접속하지 못했습니다. 폰의 인터넷 연결을 확인해 주세요.')))
          }
          onMessage={(e) => {
            try {
              const d = JSON.parse(e.nativeEvent.data);
              if (typeof d.fid === 'number') {
                const p = pending.current;
                if (!p || p.kind !== 'fetch' || p.fid !== d.fid) return;
                const html = String(d.html || '');
                // 정상 본문(또는 목차)이 왔을 때만 사용. 보안 확인 화면·오류면 보통 방식(새 창)으로 다시 받음
                const good = d.code === 200 && /class=["'][^"']*(page-content|toc-item)/.test(html) &&
                  !/<title>[^<]*(잠시만|Just a moment|Attention Required)/i.test(html);
                clearTimeout(p.timer);
                pending.current = null;
                if (good) p.resolve(html);
                else {
                  live.current = false;
                  p.reject(new WikiFetchError(d.code || 0, ''));
                }
                return;
              }
              if (d.status) {
                lastTitle.current = String(d.title || '');
                return;
              }
              if (typeof d.html === 'string' && pending.current?.kind === 'nav') {
                // 본문을 받은 창은 닫지 않고 두어, 다음 페이지부터는 이 창 안에서 글만 바로 요청함
                if (!req.asText) live.current = true;
                settle((p) => p.resolve(d.html), true);
              }
            } catch {
              /* 알 수 없는 메시지는 무시 */
            }
          }}
        />
      ) : null}
    </View>
  );
}

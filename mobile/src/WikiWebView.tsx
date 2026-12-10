// 위키독스 페이지를 받아 오는 '보이지 않는 웹뷰'. 앱 맨 위에 한 번만 붙여 둡니다.
// 위키독스는 서버(클라우드) 주소의 요청을 막으므로, 폰의 진짜 브라우저 화면(웹뷰)으로 열어서 내용을 읽습니다.
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { buildExtractScript, setWikiLoader, WikiFetchError } from './relay';

type Pending = {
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

  const settle = (fn: (p: Pending) => void) => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    fn(p);
    setReq(null); // 웹뷰를 비워 다음 페이지를 새로 엶
  };

  useEffect(() => {
    setWikiLoader(
      (url, asText = false, fresh = 0) =>
        new Promise<string>((resolve, reject) => {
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
          pending.current = { resolve, reject, timer };
          setReq({ n: ++counter.current, uri: url, asText, fresh });
        }),
    );
    return () => setWikiLoader(null);
  }, []);

  return (
    // 보안 확인 화면은 화면 크기가 너무 작으면(2x2) 통과되지 않을 수 있어, 보통 폰 화면 크기로 두고 거의 투명하게 뒤에 둡니다.
    <View pointerEvents="none" style={{ position: 'absolute', width: 360, height: 640, opacity: 0.01, left: 0, top: 0 }}>
      {req ? (
        <WebView
          key={req.n}
          ref={(w) => { if (w && req.fresh >= 1) w.clearCache?.(true); }}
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
              if (d.status) {
                lastTitle.current = String(d.title || '');
                return;
              }
              if (typeof d.html === 'string') settle((p) => p.resolve(d.html));
            } catch {
              /* 알 수 없는 메시지는 무시 */
            }
          }}
        />
      ) : null}
    </View>
  );
}

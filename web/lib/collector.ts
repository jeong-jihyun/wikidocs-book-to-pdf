// 위키독스 페이지를 "내 브라우저"가 받아 서버로 보내는 북마크릿(작은 스크립트).
// 위키독스는 클라우드 서버(Render, Vercel)를 막지만, 내 컴퓨터·폰의 브라우저는 막지 않습니다.
// 이 스크립트는 wikidocs.net 페이지 안에서 실행되어, 같은 사이트라서 막힘 없이 페이지를 받고 우리 서버로 보냅니다.
// 서버 주소와 API 키는 북마크릿 안에만 들어가며, 위키독스로는 전달되지 않습니다.

const COLLECTOR = `(async function(){
  var S = __SERVER__, K = __KEY__;
  if (window.__wdCollecting) return;
  window.__wdCollecting = true;
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;left:12px;right:12px;bottom:12px;max-width:420px;margin:auto;background:#fff;color:#111;border:2px solid #1d63ed;border-radius:14px;padding:14px 16px;font:15px/1.5 sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)';
  document.body.appendChild(box);
  var say = function(t, c){ box.innerHTML = '<b style="color:#1d63ed">위키독스 → PDF</b><br>' + t; if (c) box.style.borderColor = c; };
  var sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
  if (location.hostname !== 'wikidocs.net') {
    // 다른 사이트에서 누른 경우: 경고창 대신 안내 상자와 '책 열기' 버튼을 보여 줍니다.
    box.style.borderColor = '#e08a00';
    box.innerHTML = '<b style="color:#1d63ed">위키독스 → PDF</b><br>이 북마크는 <b>위키독스 책 페이지</b>에서 눌러야 합니다.<br><a href="https://wikidocs.net/" target="_blank" rel="noopener" style="display:inline-block;margin:8px 8px 0 0;background:#1d63ed;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none;font-weight:700">위키독스 열기</a><button id="wd-close" style="margin-top:8px;padding:8px 14px;border-radius:8px;border:1px solid #ccc;background:#fff">닫기</button>';
    document.getElementById('wd-close').onclick = function(){ box.remove(); window.__wdCollecting = false; };
    return;
  }
  function b64(t) { var u = new TextEncoder().encode(t), s = '', i; for (i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  async function api(path, method, body){
    var res = await fetch(S + path, { method: method || 'GET', headers: { 'X-API-Key': K, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    var txt = await res.text(), data = null;
    try { data = JSON.parse(txt); } catch (e) {}
    if (!res.ok) { var err = new Error((data && typeof data.detail === 'string') ? data.detail : ('서버 오류 ' + res.status)); err.status = res.status; throw err; }
    return data;
  }
  async function get(url, fresh){
    for (var a = 0; a < 3; a++) {
      try {
        var r = await fetch(url, { credentials: 'same-origin', cache: (fresh || a > 0) ? 'reload' : 'default' });
        if (r.status === 200) return await r.text();
        if (r.status === 404) { var e1 = new Error('없는 페이지입니다(404).'); e1.fatal = true; throw e1; }
        if (r.status === 429) await sleep(10000);
      } catch (e) { if (e.fatal) throw e; }
      await sleep(2000 * (a + 1));
    }
    throw new Error('페이지를 받지 못했습니다.');
  }
  var jobId = '';
  try {
    say('작업을 찾는 중…');
    var p = await api('/relay/pending');
    jobId = p.id;
    var delay = Math.max(0.5, Number(p.delay_sec) || 1);
    say('목차를 받는 중…');
    var toc = await api('/jobs/' + jobId + '/relay/toc', 'POST', { html_b64: b64(await get(p.book_url)) });
    var n = toc.items.length, streak = 0, last = '';
    for (var i = 0; i < n; i++) {
      var it = toc.items[i], html = '', error = '';
      await sleep(delay * 1000);
      for (var a = 0; a < 3; a++) { try { html = await get(it.url, a > 0); error = ''; break; } catch (e) { error = e.message; await sleep(2000 * (a + 1)); } }
      streak = error ? streak + 1 : 0; last = error || last;
      if (streak >= 15) { await api('/jobs/' + jobId + '/relay/abort', 'POST', { message: '연속 15개 페이지를 받지 못해 중단합니다. 마지막 사유: ' + last }); throw new Error('연속으로 받지 못해 중단했습니다. ' + last); }
      if (error && streak % 5 === 0) await sleep(20000);
      var sent = false;
      for (var w = 0; w < 4 && !sent; w++) { try { if (w) await sleep([0, 3000, 8000, 15000][w]); await api('/jobs/' + jobId + '/relay/page', 'POST', { id: it.id, html_b64: b64(html), error: error }); sent = true; } catch (e2) { if (e2 && (e2.status === 404 || e2.status === 409)) throw e2; } }
      if (!sent) { try { await api('/jobs/' + jobId + '/relay/page', 'POST', { id: it.id, html_b64: '', error: '서버로 보내지 못해 건너뜀' }); } catch (e3) {} }
      say('<b>' + toc.title + '</b><br>페이지 받는 중 ' + (i + 1) + ' / ' + n + '<br><small>이 탭을 닫지 말고 열어 두세요.</small>');
    }
    await api('/jobs/' + jobId + '/relay/finish', 'POST');
    say('다 보냈습니다. 서버가 PDF를 만드는 중이에요.<br>변환 화면으로 돌아가 보세요.', '#1a9d55');
  } catch (e) {
    say('멈췄습니다: ' + (e && e.message ? e.message : e), '#d63b3b');
    if (jobId && !(e && (e.status === 404 || e.status === 409))) { try { await api('/jobs/' + jobId + '/relay/abort', 'POST', { message: '브라우저에서 받는 중 오류: ' + (e && e.message ? e.message : e) }); } catch (x) {} }
  } finally {
    window.__wdCollecting = false;
  }
})();`;

/** 북마크 주소(javascript:...)로 쓸 문자열. 서버 주소와 API 키가 들어갑니다. */
export function buildBookmarklet(server: string, key: string): string {
  const code = COLLECTOR.replace('__SERVER__', JSON.stringify(server)).replace('__KEY__', JSON.stringify(key));
  return 'javascript:' + encodeURIComponent(code);
}

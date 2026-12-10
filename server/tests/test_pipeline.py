"""서버 전체 흐름 시험 (가짜 위키독스 사용).  실행: cd server && python -m pytest -q"""
import io
import os
import sys
import time

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))
import mock_wikidocs as mock  # noqa: E402

KEY = {"X-API-Key": "testkey"}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    srv, base = mock.start()
    mp = pytest.MonkeyPatch()
    mp.setenv("WIKIDOCS_BASE", base)
    mp.setenv("API_KEY", "testkey")
    mp.setenv("MIN_DELAY_SEC", "0")
    mp.setenv("WORK_DIR", str(tmp_path_factory.mktemp("work")))
    mp.setenv("GOOGLE_CLIENT_ID", "cid")
    mp.setenv("GOOGLE_CLIENT_SECRET", "secret")
    mp.setenv("PUBLIC_BASE_URL", "https://example.onrender.com")
    yield base
    mp.undo()
    srv.shutdown()


@pytest.fixture(scope="module")
def client(env):
    from app.main import app

    return TestClient(app)


def wait_done(client, jid, timeout=180):
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = client.get(f"/jobs/{jid}", headers=KEY).json()
        if j["status"] in ("done", "error", "cancelled"):
            return j
        time.sleep(0.3)
    raise AssertionError("시간 초과")


# ── 설정값 ──
def test_config_validation(env):
    from app.step2_config import JobConfig

    ok = JobConfig(book_url=f"{env}/book/9999/", output_name='a/b:c*.txt')
    assert ok.book_url == f"{env}/book/9999"
    assert ok.output_name.endswith(".pdf") and "/" not in ok.output_name and ":" not in ok.output_name
    for bad in ["https://evil.com/book/1", f"{env}/12345", f"{env}/book/abc", "javascript:alert(1)"]:
        with pytest.raises(Exception):
            JobConfig(book_url=bad)


# ── 파서 ──
def test_parsers(env):
    from app.step3_crawler import parse_page, parse_toc

    title, items = parse_toc(mock.toc_html(), env)
    assert title == "시험용 가상 책"
    assert [i.id for i in items][:2] == ["1001", "1002"]
    assert items[3].depth == 2 and items[3].parent_id == "1003"

    p = parse_page(mock.page_html("1002"), env + "/1002")
    assert p.title == "설치 방법"
    assert "Copy" not in p.html and "<script" not in p.html and "alert" not in p.html
    assert "hljs-string" in p.html and "pip install" in p.html
    assert "메뉴 광고" not in p.html  # 본문 밖 영역은 제외

    p = parse_page(mock.page_html("1003"), env + "/1003")
    assert p.images == [env + "/img/big.png"]


def test_parse_page_without_content_area_fails_loudly():
    from app.step3_crawler import CrawlError, parse_page

    with pytest.raises(CrawlError):
        parse_page("<html><body><h1>x</h1><p>본문 영역 없음</p></body></html>", "http://x/1")


# ── 인증 ──
def test_auth(client):
    assert client.get("/health").json()["ok"] is True
    assert client.get("/ping").status_code == 401
    assert client.get("/ping", headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.get("/ping", headers=KEY).status_code == 200
    r = client.post("/jobs", json={"book_url": "https://evil.com/book/1"}, headers=KEY)
    assert r.status_code == 422


# ── 전체 흐름 ──
def test_full_job(client, env):
    r = client.post("/jobs", headers=KEY, json={
        "book_url": f"{env}/book/9999", "output_name": "시험 책", "delay_sec": 0,
    })
    assert r.status_code == 200
    jid = r.json()["id"]
    j = wait_done(client, jid)
    assert j["status"] == "done", (j["message"], j["logs"])
    assert j["total"] == 8 and j["book_title"] == "시험용 가상 책"
    assert j["failed_count"] == 1 and "404" in j["failed"][0]["reason"]
    assert j["pdf"]["name"] == "시험 책.pdf" and j["pdf"]["pages"] >= 10

    pdf = client.get(f"/jobs/{jid}/pdf", headers=KEY)
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
    rd = PdfReader(io.BytesIO(pdf.content))
    assert len(rd.pages) == j["pdf"]["pages"]

    text = "\n".join(p.extract_text() for p in rd.pages)
    for must in ["시험용 가상 책", "목 차", "설치 방법", "첫 번째 예제", "pip install", "인용문도 보입니다", "첫째", "둘째"]:
        assert must in text, must
    assert "Copy" not in text and "나쁜 스크립트" not in text
    assert "불러오지 못했습니다" in text          # 404 페이지 → 안내문
    assert "그림을 불러오지 못했습니다" in text    # 깨진 그림 → 대체 문구

    # 북마크 계층: 최상위 2개(01, 02), 첫째 아래에 2개
    top = [o for o in rd.outline if not isinstance(o, list)]
    assert [o.title for o in top] == ["01 시작하기", "02 활용하기"]
    # 큰 그림이 들어갔는지(그림 XObject 존재) + 축소되었는지
    found = []
    for p in rd.pages:
        xo = p["/Resources"].get("/XObject", {}) if "/Resources" in p else {}
        for k in xo:
            o = xo[k].get_object()
            if o.get("/Subtype") == "/Image":
                found.append((int(o["/Width"]), int(o["/Height"])))
    assert found and max(w for w, _ in found) <= 1100, found

    # 쪽 번호와 목차 번호: 표지 제외, 목차가 1쪽
    assert "1" in rd.pages[1].extract_text()

    # 서버가 위키독스 외 주소에 접속하지 않았는지는 mock 로그로 확인
    assert all(h.startswith(("/robots.txt", "/book/", "/img/", "/10")) for h in mock.Handler.hits)

    # 삭제
    assert client.delete(f"/jobs/{jid}", headers=KEY).status_code == 200
    assert client.get(f"/jobs/{jid}", headers=KEY).status_code == 404


def test_max_pages_and_no_toc_no_images(client, env):
    r = client.post("/jobs", headers=KEY, json={
        "book_url": f"{env}/book/9999", "max_pages": 2, "delay_sec": 0, "include_toc": False, "include_images": False,
    })
    j = wait_done(client, r.json()["id"])
    assert j["status"] == "done" and j["total"] == 2
    assert j["pdf"]["pages"] == 1 + 2 or j["pdf"]["pages"] >= 3  # 표지 + 장들(목차 없음)


def test_cancel(client, env):
    r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "delay_sec": 3})
    jid = r.json()["id"]
    time.sleep(1.0)
    client.delete(f"/jobs/{jid}", headers=KEY)
    j = wait_done(client, jid, timeout=30)
    assert j["status"] == "cancelled"


def test_missing_book_reports_error(client, env):
    r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/1234", "delay_sec": 0})
    j = wait_done(client, r.json()["id"])
    assert j["status"] == "error" and "404" in j["message"]


# ── 구글 로그인·드라이브 (구글 서버 대신 가짜 응답) ──
class FakeResp:
    def __init__(self, status=200, json=None, headers=None, text=""):
        self.status_code, self._j, self.headers, self.text = status, json or {}, headers or {}, text or str(json)

    def json(self):
        return self._j


def test_google_flow(client, tmp_path, monkeypatch):
    from urllib.parse import parse_qs, urlparse

    from app import step6_drive as d

    r = client.post("/auth/google/start", headers=KEY).json()
    q = parse_qs(urlparse(r["url"]).query)
    assert q["client_id"] == ["cid"] and q["redirect_uri"] == ["https://example.onrender.com/auth/google/callback"]
    assert "https://www.googleapis.com/auth/drive" in q["scope"][0]
    sid, state = r["session_id"], q["state"][0]
    assert client.get(f"/auth/session/{sid}", headers=KEY).json()["signed_in"] is False

    calls = []

    def fake_post(url, **kw):
        calls.append(("POST", url, kw))
        if url == d.TOKEN_URL:
            return FakeResp(json={"access_token": "AT", "refresh_token": "RT", "expires_in": 3600})
        if url == d.UPLOAD:
            return FakeResp(headers={"Location": "https://upload.example/session1"})
        raise AssertionError(url)

    def fake_get(url, **kw):
        calls.append(("GET", url, kw))
        return FakeResp(json={"email": "me@example.com"})

    def fake_request(method, url, **kw):
        calls.append((method, url, kw))
        if url.endswith("/files") and method == "GET":
            return FakeResp(json={"files": [{"id": "f1", "name": "문서"}, {"id": "f2", "name": "책"}]})
        return FakeResp(json={"name": "문서"})

    def fake_put(url, data=None, **kw):
        calls.append(("PUT", url, kw))
        data.read()
        return FakeResp(json={"id": "file9", "name": "x.pdf", "webViewLink": "https://drive.google.com/file/d/file9"})

    monkeypatch.setattr(d.requests, "post", fake_post)
    monkeypatch.setattr(d.requests, "get", fake_get)
    monkeypatch.setattr(d.requests, "request", fake_request)
    monkeypatch.setattr(d.requests, "put", fake_put)

    # 잘못된 state → 거부
    assert client.get("/auth/google/callback?code=abc&state=nope").status_code == 400
    ok = client.get(f"/auth/google/callback?code=abc&state={state}")
    assert ok.status_code == 200 and "로그인 완료" in ok.text
    assert client.get(f"/auth/session/{sid}", headers=KEY).json() == {"signed_in": True, "email": "me@example.com"}
    # 같은 state 재사용 → 거부
    assert client.get(f"/auth/google/callback?code=abc&state={state}").status_code == 400

    f = client.get("/drive/folders", params={"session": sid, "parent": "root"}, headers=KEY).json()
    assert f["name"] == "내 드라이브" and [x["name"] for x in f["folders"]] == ["문서", "책"]
    list_q = [c for c in calls if c[0] == "GET" and c[1].endswith("/files")][-1][2]["params"]["q"]
    assert "'root' in parents" in list_q and "trashed = false" in list_q
    bad = client.get("/drive/folders", params={"session": sid, "parent": "x' or '1'='1"}, headers=KEY)
    assert bad.status_code == 400

    # 업로드: 작업을 하나 만들어 완료시킨 뒤
    jr = client.post("/jobs", headers=KEY, json={"book_url": f"{mock.start.__module__ and os.environ['WIKIDOCS_BASE']}/book/9999",
                                                    "max_pages": 1, "delay_sec": 0, "include_images": False})
    jid = jr.json()["id"]
    j = wait_done(client, jid)
    assert j["status"] == "done"
    r = client.post(f"/jobs/{jid}/drive", headers=KEY, json={"session_id": sid, "folder_id": "f2"})
    assert r.status_code == 200
    for _ in range(50):
        st = client.get(f"/jobs/{jid}", headers=KEY).json()["drive"]
        if st["status"] in ("done", "error"):
            break
        time.sleep(0.1)
    assert st["status"] == "done" and st["file_id"] == "file9", st
    init = [c for c in calls if c[0] == "POST" and c[1] == d.UPLOAD][-1][2]
    assert init["json"]["parents"] == ["f2"] and init["json"]["name"] == j["output_name"]


def test_cors_preflight_allows_web_app():
    """웹 앱(브라우저)이 X-API-Key 헤더를 붙여 부를 수 있어야 한다."""
    from fastapi.testclient import TestClient
    from app.main import app

    r = TestClient(app).options(
        "/jobs",
        headers={
            "Origin": "https://example.vercel.app",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-api-key,content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "*"
    assert "x-api-key" in r.headers["access-control-allow-headers"].lower()


def test_relay_job_phone_sends_pages(client, env):
    """서버가 위키독스에 접속하지 않고, 폰이 보내 준 페이지로 PDF 를 만든다."""
    mock.Handler.hits.clear()
    r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False})
    jid = r.json()["id"]
    assert client.get(f"/jobs/{jid}", headers=KEY).json()["status"] == "collecting"
    # 목차 전에 끝내기 → 거부
    assert client.post(f"/jobs/{jid}/relay/finish", headers=KEY).status_code == 400
    # 엉터리 목차 → 거부
    assert client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": "<html></html>"}).status_code == 400
    t = client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()})
    assert t.status_code == 200
    items = t.json()["items"]
    assert len(items) >= 3
    for it in items:
        assert client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": it["id"], "html": mock.page_html(it["id"])}).status_code == 200
    st = client.get(f"/jobs/{jid}", headers=KEY).json()
    assert st["done"] == len(items) and st["status"] == "collecting"
    assert client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": "abc", "html": "x"}).status_code == 400
    assert client.post(f"/jobs/{jid}/relay/finish", headers=KEY).status_code == 200
    j = wait_done(client, jid)
    assert j["status"] == "done", (j["message"], j["logs"])
    assert j["pdf"]["pages"] >= len(items)
    assert mock.Handler.hits == []  # 서버는 위키독스에 한 번도 접속하지 않음
    # 끝난 뒤에는 더 못 보냄
    assert client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": "1", "html": "x"}).status_code == 409


def test_relay_missing_page_and_cancel(client, env):
    r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False})
    jid = r.json()["id"]
    items = client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()}).json()["items"]
    # 첫 장만 보내고 마무리 → 나머지는 '실패 안내'로 들어가 PDF 는 완성(연속 5개 미만)
    first = items[0]
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": first["id"], "html": mock.page_html(first["id"])})
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": items[1]["id"], "error": "접근이 거부되었습니다(403)."})
    client.post(f"/jobs/{jid}/relay/finish", headers=KEY)
    j = wait_done(client, jid)
    assert j["failed_count"] >= 1
    # 취소
    r2 = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True})
    j2 = r2.json()["id"]
    assert client.delete(f"/jobs/{j2}", headers=KEY).status_code == 200
    assert client.get(f"/jobs/{j2}", headers=KEY).json()["status"] == "cancelled"
    assert client.post(f"/jobs/{j2}/relay/toc", headers=KEY, json={"html": mock.toc_html()}).status_code == 409


def test_relay_pending_for_web_bookmarklet(client, env):
    """웹 북마크릿이 수집을 기다리는 가장 최근 작업을 찾는다."""
    # 이전 시험에서 남은 대기 작업 정리
    for j in list(__import__("app.main", fromlist=["manager"]).manager.jobs.values()):
        if j.status == "collecting":
            client.delete(f"/jobs/{j.id}", headers=KEY)
    assert client.get("/relay/pending", headers=KEY).status_code == 404
    jid = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True}).json()["id"]
    p = client.get("/relay/pending", headers=KEY)
    assert p.status_code == 200 and p.json()["id"] == jid and p.json()["book_url"].endswith("/book/9999")
    # 목차를 받은 작업은 더 이상 '대기'가 아님
    client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()})
    assert client.get("/relay/pending", headers=KEY).status_code == 404
    assert client.get("/relay/pending").status_code in (401, 403)


def test_item_codes_and_toc_endpoint(client, env):
    """목차별 상태 글자열(o/f/w/p)과 목차 목록 주소."""
    jid = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False}).json()["id"]
    assert client.get(f"/jobs/{jid}", headers=KEY).json()["item_codes"] == ""
    items = client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()}).json()["items"]
    toc = client.get(f"/jobs/{jid}/toc", headers=KEY).json()
    assert [i["id"] for i in toc["items"]] == [i["id"] for i in items] and toc["title"]
    n = len(items)
    assert client.get(f"/jobs/{jid}", headers=KEY).json()["item_codes"] == "w" + "p" * (n - 1)
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": items[0]["id"], "html": mock.page_html(items[0]["id"])})
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": items[1]["id"], "error": "403"})
    codes = client.get(f"/jobs/{jid}", headers=KEY).json()["item_codes"]
    assert codes[0] in "ovc" and codes[1:3] == "fw" and len(codes) == n  # 받은 장은 곧바로 변환(v)→완성(c)
    client.delete(f"/jobs/{jid}", headers=KEY)


def test_split_items_skips_non_body():
    from app.step3_crawler import TocItem, split_items
    mk = lambda i, t: TocItem(id=str(i), title=t, depth=0, parent_id="", url="")
    items = [mk(1, "시작하기"), mk(2, "광고"), mk(3, "후원 안내"), mk(4, "광고 없이 쓰는 법"), mk(5, "Sponsors")]
    keep, skipped = split_items(items)
    assert [i.title for i in keep] == ["시작하기", "광고 없이 쓰는 법"]
    assert [i.title for i in skipped] == ["광고", "후원 안내", "Sponsors"]
    only = [mk(1, "광고")]
    assert split_items(only) == (only, [])


def test_relay_accepts_base64_html(client, env):
    import base64
    h = KEY
    r = client.post("/jobs", headers=h, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False})
    jid = r.json()["id"]
    # 방화벽이 막을 만한 글자가 들어 있어도 base64 로 보내면 그대로 받아야 함
    scary = "<html><body><pre>cat /etc/passwd; rm -rf / ; <script>alert(1)</script> ' OR 1=1 --</pre></body></html>"
    r = client.post(f"/jobs/{jid}/relay/page", headers=h, json={"id": "123", "html_b64": base64.b64encode(scary.encode()).decode()})
    assert r.status_code == 200
    r = client.post(f"/jobs/{jid}/relay/page", headers=h, json={"id": "124", "html_b64": "%%%"})
    assert r.status_code in (200, 400)


def test_image_embedder_gives_up_after_streak():
    import time
    from app.step3_images import ImageEmbedder
    e = ImageEmbedder("https://wikidocs.net")
    e._download = lambda url: None  # 모든 그림 받기가 실패하는 상황
    for i in range(4):
        assert e.to_data_uri(f"https://wikidocs.net/img{i}.png") is None
    assert e.disabled
    t0 = time.time()
    assert e.to_data_uri("https://wikidocs.net/another.png") is None
    assert time.time() - t0 < 0.5


def test_relay_prepares_pages_while_phone_sends(client, env):
    """폰이 보내는 동안 서버가 미리 장 PDF 를 만들어 두고, 결과 PDF 는 미리 만들지 않았을 때와 같다."""
    def run(wait_before_finish: float):
        r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False})
        jid = r.json()["id"]
        items = client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()}).json()["items"]
        for it in items:
            assert client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": it["id"], "html": mock.page_html(it["id"])}).status_code == 200
        time.sleep(wait_before_finish)  # 폰이 아직 보내는 중이라고 가정 → 그 사이 서버가 미리 정리
        assert client.post(f"/jobs/{jid}/relay/finish", headers=KEY).status_code == 200
        j = wait_done(client, jid)
        assert j["status"] == "done", (j["message"], j["logs"])
        return j, len(items)

    j1, n = run(3.0)
    assert any("미리 변환" in l for l in j1["logs"]), j1["logs"]
    # 같은 페이지를 다른 내용으로 다시 보내면 미리 만든 것을 쓰지 않고 새로 만든다
    r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True, "include_images": False})
    jid = r.json()["id"]
    items = client.post(f"/jobs/{jid}/relay/toc", headers=KEY, json={"html": mock.toc_html()}).json()["items"]
    first = items[0]["id"]
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": first, "html": mock.page_html(first)})
    time.sleep(2.0)
    client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": first, "html": mock.page_html(first).replace("</body>", "<p>다시 보낸 내용</p></body>")})
    for it in items[1:]:
        client.post(f"/jobs/{jid}/relay/page", headers=KEY, json={"id": it["id"], "html": mock.page_html(it["id"])})
    client.post(f"/jobs/{jid}/relay/finish", headers=KEY)
    j2 = wait_done(client, jid)
    assert j2["status"] == "done", (j2["message"], j2["logs"])
    assert j2["pdf"]["pages"] == j1["pdf"]["pages"]


def test_new_relay_job_closes_stale_collecting_jobs(client, env):
    """멈춘 옛 '받는 중' 작업이 자리를 차지해 새 변환이 막히지 않는다."""
    ids = []
    for _ in range(5):  # MAX_ACTIVE(3)보다 많이 만들어도 계속 시작할 수 있어야 함
        r = client.post("/jobs", headers=KEY, json={"book_url": f"{env}/book/9999", "relay": True})
        assert r.status_code == 200, r.text
        ids.append(r.json()["id"])
    states = [client.get(f"/jobs/{i}", headers=KEY).json()["status"] for i in ids]
    assert states[:-1] == ["cancelled"] * 4 and states[-1] == "collecting", states


def test_codes_show_made_and_converting(client, env):
    """변환 중(v)·장 PDF 완성(c) 표시가 받음(o)보다 앞서고, 실패(f)·제외(s)는 그대로 둔다."""
    from app.step4_runner import manager
    from app.step4_runner import Job, JobConfig
    job = Job(id="t", cfg=JobConfig.model_construct(book_url="x"))
    job.toc_items = [{"id": x, "title": x, "depth": 0} for x in "abcde"]
    job.item_state.update({"a": "o", "d": "f", "e": "s"})
    job.made.update({"a", "d"})
    job.converting.add("b")
    assert job.item_codes()[:2] == "cv" and job.item_codes()[3:] == "fs"

"""서버 진입점 (FastAPI)

앱이 부르는 주소
  GET  /health                       서버 살아있는지 (인증 없음)
  GET  /ping                         API 키가 맞는지 확인
  POST /jobs                         변환 시작  (2단계 설정값을 받음)
  GET  /jobs/{id}                    진행 상황 (4단계)
  GET  /jobs/{id}/pdf                완성된 PDF 내려받기 (5단계)
  DELETE /jobs/{id}                  취소/삭제
  POST /auth/google/start            구글 로그인 시작 (6단계)
  GET  /auth/google/callback         구글이 돌려보내는 주소 (인증 없음, state 로 확인)
  GET  /auth/session/{sid}           로그인 됐는지
  GET  /drive/folders                폴더 목록
  POST /jobs/{id}/drive              선택한 폴더에 PDF 저장
"""
from __future__ import annotations

import base64
import html
import os
import secrets
import shutil
import threading
import time

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from .step2_config import VERSION, JobConfig, settings, wikidocs_base
from .step3_crawler import CrawlError, parse_toc, split_items
from .step4_runner import PagePrep, manager
from .step6_drive import DriveError, google

app = FastAPI(title="wikidocs-book-to-pdf", version=VERSION)

# 웹 앱(브라우저)이 다른 주소에서 이 서버를 부를 수 있게 허용. 쿠키는 쓰지 않고 X-API-Key 로만 인증하므로 * 여도 안전합니다.
# 특정 주소만 허용하려면 환경변수 CORS_ORIGINS="https://내앱.vercel.app" (쉼표로 여러 개) 로 지정하세요.
_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["X-API-Key", "Content-Type"],
    expose_headers=["Content-Disposition", "Content-Length"],
)


def require_key(x_api_key: str = Header(default="")) -> None:
    key = settings.api_key
    if not key:
        raise HTTPException(503, "서버에 API_KEY 환경변수가 설정되지 않았습니다.")
    if not secrets.compare_digest(x_api_key.encode(), key.encode()):
        raise HTTPException(401, "API 키가 올바르지 않습니다.")


@app.get("/health")
def health():
    return {"ok": True, "version": VERSION, "google_configured": google.configured()}


@app.get("/ping", dependencies=[Depends(require_key)])
def ping():
    return {"ok": True, "google_configured": google.configured()}


# ── 변환 작업 ──
@app.post("/jobs", dependencies=[Depends(require_key)])
def create_job(cfg: JobConfig):
    try:
        job = manager.submit(cfg)
    except CrawlError as e:
        raise HTTPException(429, str(e))
    return {"id": job.id}


def _job(job_id: str):
    job = manager.get(job_id)
    if not job:
        raise HTTPException(404, "작업을 찾을 수 없습니다(서버가 다시 시작되었거나 오래되어 삭제됨).")
    return job


def _decode_b64_html(b64: str) -> str:
    """폰·북마크릿은 페이지를 base64로 감싸 보냅니다. (코드 예제 같은 글자를 서버 앞단 방화벽이 공격으로 오해해 403으로 막는 일을 피함)"""
    try:
        return base64.b64decode(b64.encode("ascii"), validate=False).decode("utf-8", "replace")
    except Exception:
        raise HTTPException(400, "전송된 내용을 해석하지 못했습니다(base64).")


class RelayToc(BaseModel):
    html: str = ""
    html_b64: str = ""


class RelayPage(BaseModel):
    id: str
    html: str = ""
    html_b64: str = ""
    error: str = ""


_MAX_RELAY_HTML = 4 * 1024 * 1024


def _relay_job(job_id: str):
    job = _job(job_id)
    if not job.cfg.relay:
        raise HTTPException(400, "폰 전송 방식으로 만든 작업이 아닙니다.")
    if job.status != "collecting":
        raise HTTPException(409, "이 작업은 이미 수집이 끝났거나 취소되었습니다.")
    return job


@app.get("/relay/pending", dependencies=[Depends(require_key)])
def relay_pending():
    """웹 북마크릿이 '지금 받아 줄 책'을 찾는 데 쓰는 주소. 수집 대기 중인 가장 최근 작업을 알려 줍니다."""
    waiting = [j for j in manager.jobs.values() if j.status == "collecting" and j.cfg.relay and not j.toc_html]
    if not waiting:
        raise HTTPException(404, "수집을 기다리는 작업이 없습니다. 웹 화면에서 먼저 '변환 시작'을 눌러 주세요.")
    job = max(waiting, key=lambda j: j.created)
    return {"id": job.id, "book_url": job.cfg.book_url, "delay_sec": job.cfg.delay_sec}


@app.post("/jobs/{job_id}/relay/toc", dependencies=[Depends(require_key)])
def relay_toc(job_id: str, body: RelayToc):
    job = _relay_job(job_id)
    if body.html_b64:
        body.html = _decode_b64_html(body.html_b64)
    if len(body.html) > _MAX_RELAY_HTML:
        raise HTTPException(413, "목차 페이지가 너무 큽니다.")
    title, items = parse_toc(body.html, wikidocs_base())
    if not items:
        raise HTTPException(400, "목차를 찾지 못했습니다. 공개된 책 주소가 맞는지, 폰에서 책 페이지가 열리는지 확인해 주세요.")
    all_items = items
    items, skipped = split_items(items)
    if job.cfg.max_pages:
        skipped = skipped + items[job.cfg.max_pages:]  # 범위 밖 항목도 '제외'로 표시
        items = items[: job.cfg.max_pages]
    job.toc_html, job.book_title, job.total, job.done = body.html, title, len(items), 0
    job.toc_items = [{"id": it.id, "title": it.title, "depth": it.depth} for it in all_items]
    for sk in skipped:
        job.item_state[sk.id] = "s"
    job.phase, job.message = "crawl", "폰에서 페이지를 받는 중"
    job.log(f"책 '{title}' — 문서 {len(items)}개 (폰이 받아서 전달)")
    return {"title": title, "items": [{"id": it.id, "title": it.title, "url": it.url} for it in items]}


@app.post("/jobs/{job_id}/relay/page", dependencies=[Depends(require_key)])
def relay_page(job_id: str, body: RelayPage):
    job = _relay_job(job_id)
    if not body.id.isdigit():
        raise HTTPException(400, "문서 번호가 올바르지 않습니다.")
    if body.html_b64:
        body.html = _decode_b64_html(body.html_b64)
    if len(body.html) > _MAX_RELAY_HTML:
        raise HTTPException(413, "페이지가 너무 큽니다.")
    with job.lock:
        job.pages[body.id] = (body.html, body.error[:200])
        job.done = len(job.pages)
    job.message = f"폰에서 받는 중 ({job.done}/{job.total})"
    # 폰이 다음 페이지를 받는 동안, 서버는 이 페이지를 미리 정리·변환해 둡니다
    if body.html and not body.error:
        with job.lock:
            if job.prep is None:
                job.prep = PagePrep(job)
        job.prep.submit(body.id)
    return {"ok": True, "received": job.done}


class RelayAbort(BaseModel):
    message: str = "폰에서 페이지를 받지 못했습니다."


@app.post("/jobs/{job_id}/relay/abort", dependencies=[Depends(require_key)])
def relay_abort(job_id: str, body: RelayAbort):
    """폰이 위키독스에서 받기에 실패했을 때, 이유를 화면에 보여 주며 작업을 멈춥니다."""
    job = _relay_job(job_id)
    job.status, job.message, job.finished = "error", body.message[:300], time.time()
    job.log("오류: " + job.message)
    return {"ok": True}


@app.post("/jobs/{job_id}/relay/finish", dependencies=[Depends(require_key)])
def relay_finish(job_id: str):
    job = _relay_job(job_id)
    if not job.toc_html:
        raise HTTPException(400, "목차가 아직 전달되지 않았습니다.")
    manager.start(job)
    return {"ok": True}


@app.get("/jobs/{job_id}", dependencies=[Depends(require_key)])
def job_status(job_id: str):
    return _job(job_id).to_public()


@app.get("/jobs/{job_id}/toc", dependencies=[Depends(require_key)])
def job_toc(job_id: str):
    """목차 화면용: 책 제목과 목차(번호·제목·깊이). 상태는 /jobs/{id} 의 item_codes 와 순서가 같다."""
    job = _job(job_id)
    return {"title": job.book_title, "items": job.toc_items}


@app.get("/jobs/{job_id}/pdf", dependencies=[Depends(require_key)])
def job_pdf(job_id: str):
    job = _job(job_id)
    if job.status != "done" or not os.path.exists(job.pdf_path):
        raise HTTPException(409, "아직 PDF가 완성되지 않았습니다.")
    return FileResponse(job.pdf_path, media_type="application/pdf", filename=job.cfg.output_name)


@app.delete("/jobs/{job_id}", dependencies=[Depends(require_key)])
def job_cancel(job_id: str):
    job = _job(job_id)
    if job.status == "collecting":
        job.cancel.set()
        job.status, job.message, job.finished = "cancelled", "사용자가 취소했습니다", time.time()
        return {"ok": True, "cancelling": True}
    if job.status in ("queued", "running"):
        job.cancel.set()
        return {"ok": True, "cancelling": True}
    shutil.rmtree(os.path.join(settings.work_dir, job.id), ignore_errors=True)
    manager.jobs.pop(job.id, None)
    return {"ok": True}


# ── 구글 로그인 / 드라이브 ──
@app.post("/auth/google/start", dependencies=[Depends(require_key)])
def google_start():
    try:
        sid, url = google.start()
    except DriveError as e:
        raise HTTPException(503, str(e))
    return {"session_id": sid, "url": url}


_PAGE = """<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>
<style>body{{font-family:sans-serif;padding:28px;text-align:center;color:#102a43}}
a.b{{display:inline-block;margin-top:18px;padding:14px 22px;background:#1c64f2;color:#fff;border-radius:10px;text-decoration:none}}</style>
</head><body><h2>{title}</h2><p>{msg}</p>{button}</body></html>"""


@app.get("/auth/google/callback", response_class=HTMLResponse)
def google_callback(code: str = "", state: str = "", error: str = ""):
    if error or not code or not state:
        msg = html.escape(error or "로그인이 취소되었습니다.")
        return HTMLResponse(_PAGE.format(title="로그인 실패", msg=msg, button=""), status_code=400)
    try:
        google.callback(code, state)
    except DriveError as e:
        return HTMLResponse(_PAGE.format(title="로그인 실패", msg=html.escape(str(e)), button=""), status_code=400)
    return HTMLResponse(_PAGE.format(
        title="로그인 완료", msg="이 창을 닫고 앱으로 돌아가세요.",
        button='<a class="b" href="wikidocs2pdf://auth?ok=1">앱으로 돌아가기</a>'
               '<script>setTimeout(function(){location.href="wikidocs2pdf://auth?ok=1"},400)</script>',
    ))


@app.get("/auth/session/{sid}", dependencies=[Depends(require_key)])
def google_session(sid: str):
    return google.info(sid)


@app.delete("/auth/session/{sid}", dependencies=[Depends(require_key)])
def google_logout(sid: str):
    google.logout(sid)
    return {"ok": True}


@app.get("/drive/folders", dependencies=[Depends(require_key)])
def drive_folders(session: str = Query(...), parent: str = Query("root")):
    try:
        return google.list_folders(session, parent)
    except DriveError as e:
        raise HTTPException(400, str(e))


class DriveBody(BaseModel):
    session_id: str
    folder_id: str = "root"


def _upload_in_background(job, body: DriveBody) -> None:
    try:
        job.drive = {"status": "uploading", "message": "드라이브에 올리는 중"}
        res = google.upload(body.session_id, body.folder_id, job.pdf_path, job.cfg.output_name)
        job.drive = {"status": "done", **res}
    except DriveError as e:
        job.drive = {"status": "error", "message": str(e)}
    except Exception as e:
        job.drive = {"status": "error", "message": f"{type(e).__name__}: {e}"}


@app.post("/jobs/{job_id}/drive", dependencies=[Depends(require_key)])
def job_to_drive(job_id: str, body: DriveBody):
    job = _job(job_id)
    if job.status != "done" or not os.path.exists(job.pdf_path):
        raise HTTPException(409, "아직 PDF가 완성되지 않았습니다.")
    if job.drive.get("status") == "uploading":
        return job.drive
    job.drive = {"status": "uploading", "message": "드라이브에 올리는 중"}
    threading.Thread(target=_upload_in_background, args=(job, body), daemon=True).start()
    return job.drive

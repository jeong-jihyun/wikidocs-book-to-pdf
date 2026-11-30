'use client';
// 5단계: PDF 받기 / 6단계: 구글 드라이브에 저장
import React, { useEffect, useState } from 'react';
import { Api, JobStatus } from '@/lib/api';
import { Settings } from '@/lib/storage';
import { Bar, Btn, Card, Label, Note, StepBadge } from './ui';

function fmtSize(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`;
}

export function ResultScreen({ api, initial, settings, onNew, onSettings }: {
  api: Api; initial: JobStatus; settings: Settings; onNew: () => void; onSettings: () => void;
}) {
  const [job, setJob] = useState<JobStatus>(initial);
  const [dlPct, setDlPct] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [uploading, setUploading] = useState(false);
  const canDrive = !!settings.googleSession && !!settings.driveFolderId;
  const drive = job.drive;

  // 드라이브 업로드 중이면 끝날 때까지 상태를 확인
  useEffect(() => {
    if (drive.status !== 'uploading') return;
    const t = setInterval(async () => { try { setJob(await api.getJob(job.id)); } catch { /* 다음 번에 다시 */ } }, 1500);
    return () => clearInterval(t);
  }, [drive.status, api, job.id]);

  const downloadPdf = async () => {
    setErr(''); setDlPct(0);
    try {
      const uri = await api.downloadPdf(job.id, job.pdf?.name ?? job.output_name, (w, t) => setDlPct(t > 0 ? w / t : 0));
      const [url, name] = uri.split('#');
      const a = document.createElement('a');
      a.href = url; a.download = decodeURIComponent(name || 'wikidocs.pdf');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e: any) {
      setErr(e?.message ?? 'PDF 를 받지 못했습니다.');
    } finally {
      setDlPct(null);
    }
  };

  const saveToDrive = async () => {
    setErr(''); setUploading(true);
    try {
      const d = await api.uploadToDrive(job.id, settings.googleSession, settings.driveFolderId);
      setJob({ ...job, drive: d });
    } catch (e: any) {
      setErr(e?.message ?? '드라이브 저장을 시작하지 못했습니다.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <Card tone="ok">
        <div className="big" style={{ color: 'var(--ok)' }}>PDF가 완성되었습니다 🎉</div>
        <div style={{ marginTop: 8, fontSize: 16 }}>{job.book_title}</div>
        {job.pdf ? <div className="note" style={{ marginTop: 4 }}>{job.pdf.pages}쪽 · {fmtSize(job.pdf.size)} · {job.pdf.name}</div> : null}
        {job.failed_count > 0 ? (
          <div style={{ color: 'var(--warn)', marginTop: 8, whiteSpace: 'pre-wrap' }}>
            불러오지 못한 페이지 {job.failed_count}개가 있습니다 (PDF 안에 안내 문구로 표시됨):{'\n'}
            {job.failed.slice(0, 5).map((f) => `· ${f.title}`).join('\n')}
          </div>
        ) : null}
      </Card>

      <Card>
        <StepBadge n="5" title="PDF 받기" />
        <Note text="버튼을 누르면 이 기기에 PDF 파일이 저장됩니다. 저장된 파일은 PDF 앱으로 열 수 있어요." />
        {dlPct !== null ? (<><Label text={`내려받는 중 ${Math.round(dlPct * 100)}%`} /><Bar value={dlPct} /></>) : null}
        <Btn title="PDF 받기" onClick={downloadPdf} loading={dlPct !== null} />
      </Card>

      <Card>
        <StepBadge n="6" title="구글 드라이브에 저장" />
        {!canDrive ? (
          <>
            <Note text="처음 화면에서 구글 로그인과 저장 폴더를 지정하면 여기서 바로 저장할 수 있어요." />
            <Btn title="설정에서 지정하기" kind="secondary" onClick={onSettings} />
          </>
        ) : (
          <>
            <Label text="저장할 폴더" />
            <div style={{ fontSize: 16 }}>{settings.driveFolderName}</div>
            {drive.status === 'uploading' ? <Note text="드라이브에 올리는 중입니다…" tone="warn" /> : null}
            {drive.status === 'done' ? (
              <>
                <Note text="드라이브에 저장되었습니다." tone="ok" />
                {drive.link ? <Btn title="드라이브에서 열기" kind="secondary" onClick={() => window.open(drive.link, '_blank', 'noopener')} /> : null}
              </>
            ) : null}
            {drive.status === 'error' ? <Note text={drive.message ?? '드라이브 저장에 실패했습니다.'} tone="err" /> : null}
            {drive.status !== 'uploading' ? <Btn title={drive.status === 'done' ? '한 번 더 저장' : '드라이브에 저장'} onClick={saveToDrive} loading={uploading} /> : null}
          </>
        )}
      </Card>

      {err ? <Card tone="err"><Note text={err} tone="err" /></Card> : null}
      <Btn title="새 책 변환하기" kind="ghost" onClick={onNew} />
    </>
  );
}

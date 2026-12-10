'use client';
// 3·4단계: 서버가 수집·변환하는 동안 진행 상황을 보여주는 화면
import React, { useEffect, useRef, useState } from 'react';
import { Api, ApiError, JobStatus } from '@/lib/api';
import { Bar, Btn, Card, Note, StepBadge } from './ui';
import { CollectGuide } from './CollectGuide';
import { codeCounts, TocLive } from './TocLive';

// 단계별로 전체 막대에서 차지하는 구간 (수집이 오래 걸리므로 가장 넓게)
const RANGE: Record<string, [number, number]> = {
  queued: [0, 0], toc: [0, 0.03], crawl: [0.03, 0.55], render: [0.55, 0.9], merge: [0.9, 1], done: [1, 1],
};
export function overall(j: JobStatus): number {
  const [a, b] = RANGE[j.phase] ?? [0, 0];
  const frac = j.total > 0 ? Math.min(1, j.done / j.total) : 0;
  return a + (b - a) * frac;
}

export function ProgressScreen({ api, jobId, onDone, onLeave, onReset, onOpenToc, onShowResult }: {
  api: Api; jobId: string; onDone: (j: JobStatus) => void; onLeave: () => void; onReset: () => void; onOpenToc?: () => void;
  onShowResult?: (j: JobStatus) => void;
}) {
  const [job, setJob] = useState<JobStatus | null>(null);
  const [warn, setWarn] = useState('');
  const [lost, setLost] = useState(false);
  const fails = useRef(0);
  // 이 화면을 보는 동안 작업이 끝났을 때만 결과로 넘어감 (이미 끝난 작업을 열면 진행 기록을 그대로 보여 줌)
  const sawRunning = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return; // 앞선 요청이 안 끝났으면 겹쳐 보내지 않음
      busy = true;
      try {
        const j = await api.getJob(jobId);
        if (!alive) return;
        fails.current = 0; setWarn(''); setJob(j);
        if (j.status !== 'done') sawRunning.current = true;
        else if (sawRunning.current) doneRef.current(j);
        // 브라우저 탭 제목에도 진행률 표시 (다른 탭에 있어도 보이게)
        document.title = j.status === 'done' ? '✓ PDF 완성 · 위키독스 PDF' : `${Math.round(overall(j) * 100)}% · 위키독스 PDF`;
      } catch (e: any) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) setLost(true);
        else if (++fails.current >= 3) setWarn('서버 응답을 기다리는 중입니다. 서버는 계속 작업 중이니 잠시만 기다려 주세요.');
      } finally {
        busy = false;
      }
    };
    tick();
    const t = setInterval(tick, 1000); // 1초마다 새 상태
    return () => { alive = false; clearInterval(t); document.title = '위키독스 → PDF'; };
  }, [api, jobId]);

  const finished = !!job && (job.status === 'error' || job.status === 'cancelled');
  const pct = job ? overall(job) : 0;

  return (
    <>
      <Card>
        <StepBadge n="3" title="수집·변환 진행" />
        {lost ? (
          <>
            <Note tone="err" text="서버가 이 작업을 기억하지 못합니다. (무료 서버가 다시 시작되면 작업이 사라져요.) 처음부터 다시 시작해 주세요." />
            <Btn title="설정으로 돌아가기" onClick={onReset} />
          </>
        ) : !job ? (
          <Note text="서버에 연결하는 중… (잠든 서버는 깨우는 데 1분쯤 걸려요)" />
        ) : (
          <>
            {job.book_title ? <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>{job.book_title}</div> : null}
            <div className="big" style={{ color: 'var(--primary)', fontSize: 18, marginBottom: 8 }}>
              {finished ? (job.status === 'error' ? '오류로 멈췄습니다' : '취소되었습니다') : job.phase_label}
            </div>
            <Bar value={pct} />
            <div style={{ marginTop: 8, fontSize: 15 }}>{Math.round(pct * 100)}%{job.total ? `  ·  ${job.done} / ${job.total}` : ''}</div>
            {job.item_codes ? (
              (() => {
                const k = codeCounts(job.item_codes);
                return (
                  <div style={{ marginTop: 6, fontSize: 14 }}>
                    목차 {job.item_codes.length - k.s}개 중 <span style={{ color: 'var(--primary)' }}>받음 {k.o + k.v + k.c}</span> · <span style={{ color: 'var(--ok)' }}>PDF 완성 {k.c}</span> · <span style={{ color: 'var(--err)' }}>실패 {k.f}</span>
                  </div>
                );
              })()
            ) : null}
            {!finished ? <div className="note" style={{ marginTop: 4 }}>{job.message}</div> : null}
          </>
        )}
      </Card>

      {job && job.status === 'collecting' && job.total === 0 ? <CollectGuide server={api.base} apiKey={api.key} /> : null}
      {job && job.status === 'done' && onShowResult ? <Btn title="4 결과 보기" onClick={() => onShowResult(job)} /> : null}
      {job && job.item_codes && !finished ? <TocLive api={api} jobId={jobId} codes={job.item_codes} /> : null}
      {warn ? <Card tone="warn"><Note text={warn} tone="warn" /></Card> : null}
      {job && job.failed_count > 0 && !finished ? (
        <Card tone="warn"><Note tone="warn" text={`불러오지 못한 페이지 ${job.failed_count}개 (PDF 에는 안내 문구로 들어갑니다)`} /></Card>
      ) : null}
      {job && finished ? (
        <Card tone="err">
          <div style={{ color: 'var(--err)', fontWeight: 700, marginBottom: 6 }}>이유</div>
          <Note tone="err" text={job.message} />
          <Btn title="설정으로 돌아가기" onClick={onReset} />
        </Card>
      ) : null}
      {job && job.logs.length ? (
        <Card>
          <div style={{ color: 'var(--sub)', fontWeight: 700, marginBottom: 6 }}>최근 기록</div>
          {job.logs.slice(-6).map((l, i) => <div key={i} className="logs">{l}</div>)}
        </Card>
      ) : null}
      {job && !finished && !lost ? (
        <>
          <Btn title="취소" kind="danger" onClick={async () => { try { await api.cancelJob(jobId); } catch { /* 다음 조회에서 상태가 바뀜 */ } }} />
          <Btn title="나중에 보기 (서버는 계속 작업합니다)" kind="ghost" onClick={onLeave} />
        </>
      ) : null}
    </>
  );
}

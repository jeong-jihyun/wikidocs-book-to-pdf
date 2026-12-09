'use client';
// 2단계: 책 목차와 목차별 수집 상태 (대기 ○ · 받는 중 ● · 받음 ✓ · 실패 ✕)
import React, { useEffect, useRef, useState } from 'react';
import { Api, JobStatus, TocItem } from '@/lib/api';
import { Bar, Btn, Card, Note, StepBadge } from './ui';

const MARK: Record<string, string> = { o: '✓', f: '✕', w: '●', p: '○', s: '–' };

export function TocScreen({ api, jobId, onJob, onGoProgress }: {
  api: Api; jobId: string; onJob: (j: JobStatus) => void; onGoProgress: () => void;
}) {
  const [job, setJob] = useState<JobStatus | null>(null);
  const [items, setItems] = useState<TocItem[]>([]);
  const [title, setTitle] = useState('');
  const [lost, setLost] = useState(false);
  const onJobRef = useRef(onJob);
  onJobRef.current = onJob;
  const workRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const j = await api.getJob(jobId);
        if (!alive) return;
        setJob(j); onJobRef.current(j);
      } catch (e: any) {
        if (alive && e?.status === 404) setLost(true);
      } finally { busy = false; }
    };
    tick();
    const t = setInterval(tick, 1500);
    return () => { alive = false; clearInterval(t); };
  }, [api, jobId]);

  // 목차(제목 목록)는 한 번만 받아 옴: 상태 글자 수와 맞을 때까지 다시 시도
  const need = job?.item_codes?.length ?? 0;
  useEffect(() => {
    if (!need || items.length === need) return;
    let alive = true;
    api.getToc(jobId).then((t) => { if (alive) { setItems(t.items); setTitle(t.title); } }).catch(() => {});
    return () => { alive = false; };
  }, [api, jobId, need, items.length]);

  const codes = job?.item_codes ?? '';
  const count = (c: string) => codes.split(c).length - 1;
  const ok = count('o'), bad = count('f'), working = count('w'), wait = count('p'), skip = count('s');
  const total = codes.length - skip;
  const ended = !!job && (job.status === 'error' || job.status === 'cancelled');
  const workIdx = codes.indexOf('w');

  return (
    <>
      <Card>
        <StepBadge n="2" title="목차별 수집 상태" />
        {lost ? <Note tone="err" text="서버가 이 작업을 기억하지 못합니다. 설정 탭에서 다시 시작해 주세요." />
          : !job ? <Note text="서버에 연결하는 중…" />
          : !total ? <Note tone={ended ? 'err' : undefined} text={ended ? job.message : '책 목차를 받는 중입니다. 잠시만 기다려 주세요.'} />
          : (
            <>
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>{title || job.book_title}</div>
              <Bar value={(ok + bad) / total} />
              <div style={{ marginTop: 8, fontSize: 15 }}>
                {ok + bad} / {total} 처리 · <span style={{ color: 'var(--ok)' }}>받음 {ok}</span> · <span style={{ color: 'var(--err)' }}>실패 {bad}</span> · 대기 {wait + working}{skip ? ` · 제외 ${skip}` : ''}
              </div>
              {ended ? <Note tone="err" text={job.message} /> : <div className="note" style={{ marginTop: 4 }}>{job.phase_label}</div>}
              <Btn title="3 수집·변환 진행 보기" kind="secondary" onClick={onGoProgress} />
              {workIdx >= 0 ? <Btn title="지금 받는 항목으로 이동" kind="ghost" onClick={() => workRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })} /> : null}
            </>
          )}
      </Card>
      {items.length > 0 && total > 0 ? (
        <div className="toc-list">
          {items.map((it, i) => {
            const c = codes[i] ?? 'p';
            return (
              <div key={it.id} className={`toc-row ${c}`} ref={c === 'w' ? workRef : undefined} style={{ paddingLeft: 8 + Math.min(it.depth, 3) * 12 }}>
                <span className="mk">{MARK[c]}</span>
                <span className="tt">{it.title}</span>
                {c === 'w' ? <span className="tg">받는 중</span> : null}
                {c === 's' ? <span className="tg" style={{ color: 'var(--sub)' }}>자동 제외</span> : null}
                {c === 'f' ? <span className="tg">실패</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

'use client';
// 진행 화면 안의 목차: 줄마다 상태가 실시간으로 바뀌고, 지금 처리 중인 줄을 따라 자동으로 스크롤합니다.
// (손으로 목록을 움직이면 6초 동안은 따라가기를 멈춥니다) — 폰 앱의 TocLive 와 같은 동작
import React, { useEffect, useRef, useState } from 'react';
import { Api, TocItem } from '@/lib/api';

export const ROW = 40;
export const MARK: Record<string, { ch: string; label: string }> = {
  p: { ch: '○', label: '대기' },
  w: { ch: '●', label: '받는 중' },
  o: { ch: '↓', label: '서버 도착' },
  v: { ch: '⚙', label: 'PDF 변환 중' },
  c: { ch: '✓', label: 'PDF 완성' },
  f: { ch: '✕', label: '실패' },
  s: { ch: '–', label: '제외' },
};

export function activeIndex(codes: string): number {
  for (const c of ['w', 'v']) {
    const i = codes.indexOf(c);
    if (i >= 0) return i;
  }
  return Math.max(codes.lastIndexOf('c'), codes.lastIndexOf('o'), codes.lastIndexOf('f'));
}

export function codeCounts(codes: string) {
  const n = (c: string) => codes.split(c).length - 1;
  return { p: n('p'), w: n('w'), o: n('o'), v: n('v'), c: n('c'), f: n('f'), s: n('s') };
}

export function TocRows({ items, codes }: { items: TocItem[]; codes: string }) {
  return (
    <>
      {items.map((it, i) => {
        const c = codes[i] ?? 'p';
        const m = MARK[c] ?? MARK.p;
        return (
          <div key={it.id} className={`toc-row ${c}`} style={{ paddingLeft: 8 + Math.min(it.depth, 3) * 12 }}>
            <span className="mk">{m.ch}</span>
            <span className="tt">{i + 1}. {it.title}</span>
            <span className="tg">{c === 'p' ? '' : m.label}</span>
          </div>
        );
      })}
    </>
  );
}

export function TocLive({ api, jobId, codes, height = 360 }: { api: Api; jobId: string; codes: string; height?: number }) {
  const [items, setItems] = useState<TocItem[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const auto = useRef(false);

  const need = codes.length;
  useEffect(() => {
    if (!need || items.length === need) return;
    let alive = true;
    api.getToc(jobId).then((t) => alive && setItems(t.items)).catch(() => {});
    return () => { alive = false; };
  }, [api, jobId, need, items.length]);

  const idx = activeIndex(codes);
  useEffect(() => {
    const el = box.current;
    if (!el || idx < 0 || !items.length || Date.now() - touched.current < 6000) return;
    auto.current = true;
    el.scrollTo({ top: Math.max(0, idx * ROW - height / 2 + ROW), behavior: 'smooth' });
    setTimeout(() => { auto.current = false; }, 800);
  }, [idx, items.length, height]);

  if (!need) return null;
  const k = codeCounts(codes);
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="toc-legend">
        {(['w', 'o', 'v', 'c', 'f', 'p'] as const).map((c) => (
          <span key={c} className={`lg ${c}`}>{MARK[c].ch} {MARK[c].label} {k[c]}</span>
        ))}
      </div>
      {items.length ? (
        <div
          ref={box}
          className="toc-list"
          style={{ height, overflowY: 'auto' }}
          onWheel={() => (touched.current = Date.now())}
          onTouchMove={() => (touched.current = Date.now())}
        >
          <TocRows items={items} codes={codes} />
        </div>
      ) : (
        <div className="note" style={{ padding: 12 }}>목차를 불러오는 중…</div>
      )}
    </div>
  );
}

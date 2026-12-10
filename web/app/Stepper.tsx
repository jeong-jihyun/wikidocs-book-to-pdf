'use client';
// 화면 맨 아래 탭바: 1 설정 · 2 목차 · 3 수집·변환 · 4 결과 (지나온 단계는 눌러서 돌아갈 수 있음)
import React from 'react';

export type StepKey = 'book' | 'toc' | 'progress' | 'result' | 'settings';
const STEPS: { key: StepKey; n: string; label: string }[] = [
  { key: 'book', n: '1', label: '책 변환' },
  { key: 'toc', n: '2', label: '목차' },
  { key: 'progress', n: '3', label: '수집·변환' },
  { key: 'result', n: '4', label: '결과' },
  { key: 'settings', n: '⚙', label: '설정' },
];

export function Stepper({ current, enabled, onGo }: { current: StepKey; enabled: Record<StepKey, boolean>; onGo: (k: StepKey) => void }) {
  return (
    <nav className="stepper bottom" role="tablist" aria-label="진행 단계">
      {STEPS.map((st) => (
        <button
          key={st.key}
          role="tab"
          aria-selected={st.key === current}
          className={st.key === current ? 'on' : ''}
          disabled={!enabled[st.key] || st.key === current}
          onClick={() => onGo(st.key)}
        >
          <b>{st.n}</b>
          {st.label}
        </button>
      ))}
    </nav>
  );
}

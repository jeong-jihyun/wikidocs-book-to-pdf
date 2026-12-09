'use client';
// 여러 화면에서 같이 쓰는 작은 부품들 (모바일 앱의 ui.tsx 와 같은 모양)
import React from 'react';

export type Tone = 'ok' | 'warn' | 'err' | undefined;

export function StepBadge({ n, title }: { n: string; title: string }) {
  return (
    <div className="badge-row">
      <span className="badge">{/^\d+$/.test(n) ? `${n}단계` : n}</span>
      <span className="badge-title">{title}</span>
    </div>
  );
}
export const Card = ({ children, tone }: { children: React.ReactNode; tone?: Tone }) => <div className={`card ${tone ?? ''}`}>{children}</div>;
export const Note = ({ text, tone }: { text: string; tone?: Tone }) => <div className={`note ${tone ?? ''}`}>{text}</div>;
export const Label = ({ text, hint }: { text: string; hint?: string }) => (
  <span className="label">{text}{hint ? <span className="hint">{hint}</span> : null}</span>
);

export function Field({ label, hint, ...rest }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      <Label text={label} hint={hint} />
      <input autoCapitalize="none" autoCorrect="off" spellCheck={false} {...rest} />
    </label>
  );
}

export function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="switch-row">
      <div><span className="label">{label}</span>{hint ? <span className="hint">{hint}</span> : null}</div>
      <label className="switch">
        <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
        <span />
      </label>
    </div>
  );
}

export function Btn({ title, onClick, kind = 'primary', disabled, loading }: {
  title: string; onClick: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; loading?: boolean;
}) {
  return (
    <button type="button" className={`btn ${kind === 'primary' ? '' : kind}`} onClick={onClick} disabled={disabled || loading}>
      {loading ? <span className="spin" aria-label="처리 중" /> : title}
    </button>
  );
}

export function Bar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <div style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

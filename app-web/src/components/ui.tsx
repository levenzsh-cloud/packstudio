import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { CheckStatus } from '../types';
export const StatusIcon = ({ s }: { s: CheckStatus }) =>
  s === 'pass' ? <CheckCircle2 size={15} className="ok" /> : s === 'warn' ? <AlertTriangle size={15} className="warn" /> : <XCircle size={15} className="bad" />;
export const Card = ({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>{title && <header className="card-head"><h3>{title}</h3>{right}</header>}{children}</section>
);
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}</label>
);
export const Num = ({ value, onChange, min, max, step = 1, suffix }: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; suffix?: string }) => (
  <span className="num-wrap"><input type="number" value={value} min={min} max={max} step={step}
    onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onChange(n); }} />{suffix && <em>{suffix}</em>}</span>
);
export const Stepper = ({ label, value, onChange, min, max }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number }) => (
  <div className="stepper"><span>{label}</span><div>
    <button aria-label={`${label}减一`} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
    <input className="stepper-num" type="number" aria-label={`${label}数值`} value={value} min={min} max={max}
      onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onChange(Math.max(min, Math.min(max, Math.round(n)))); }} />
    <button aria-label={`${label}加一`} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
  </div></div>
);
export const Seg = <T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) => (
  <div className="seg">{options.map((o) => <button key={o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>{o.label}</button>)}</div>
);

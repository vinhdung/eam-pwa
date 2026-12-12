import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings, DEFAULT_SETTINGS, type AppSettings } from '../db';

export function useSettings(): AppSettings {
  const s = useLiveQuery(() => getSettings(), [], undefined);
  return s || DEFAULT_SETTINGS;
}

export function Page({ title, back, right, children, large }: { title: string; back?: boolean | string; right?: ReactNode; children: ReactNode; large?: boolean }) {
  const nav = useNavigate();
  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-left">
          {back && (
            <button className="link back" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
              ‹ Lùi
            </button>
          )}
        </div>
        <div className="topbar-title">{large ? '' : title}</div>
        <div className="topbar-right">{right}</div>
      </header>
      {large && <h1 className="large-title">{title}</h1>}
      <main className="content">{children}</main>
    </div>
  );
}

export function Section({ title, children, right, footer }: { title?: ReactNode; children: ReactNode; right?: ReactNode; footer?: ReactNode }) {
  return (
    <section className="section">
      {(title || right) && (
        <div className="section-head">
          <span>{title}</span>
          {right}
        </div>
      )}
      <div className="group">{children}</div>
      {footer && <div className="section-foot">{footer}</div>}
    </section>
  );
}

export function Row({ title, sub, value, onClick, chevron, left, danger }: { title: ReactNode; sub?: ReactNode; value?: ReactNode; onClick?: () => void; chevron?: boolean; left?: ReactNode; danger?: boolean }) {
  return (
    <div className={'row' + (onClick ? ' tappable' : '') + (danger ? ' danger' : '')} onClick={onClick}>
      {left && <div className="row-left">{left}</div>}
      <div className="row-main">
        <div className="row-title">{title}</div>
        {sub && <div className="row-sub">{sub}</div>}
      </div>
      {value !== undefined && <div className="row-value">{value}</div>}
      {(chevron ?? !!onClick) && <div className="chev">›</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <div className="field-input">{children}</div>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="field toggle-field" onClick={() => onChange(!checked)}>
      <span className="field-label">{label}</span>
      <span className={'switch' + (checked ? ' on' : '')}>
        <span />
      </span>
    </div>
  );
}

export function Badge({ children, color, solid }: { children: ReactNode; color?: string; solid?: boolean }) {
  return (
    <span className={'badge' + (solid ? ' solid' : '')} style={color ? ({ '--c': color } as any) : undefined}>
      {children}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span>{title}</span>
          <button className="link" onClick={onClose}>
            Đóng
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <span>⌕</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || 'Tìm kiếm'} />
      {value && (
        <button className="link" onClick={() => onChange('')}>
          ✕
        </button>
      )}
    </div>
  );
}

export function Stat({ label, value, color, onClick, sub }: { label: string; value: ReactNode; color?: string; onClick?: () => void; sub?: string }) {
  return (
    <div className={'stat' + (onClick ? ' tappable' : '')} onClick={onClick} style={color ? ({ '--c': color } as any) : undefined}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Bars({ data, unit, color }: { data: { label: string; value: number; color?: string }[]; unit?: string; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <Empty>Chưa có dữ liệu</Empty>;
  return (
    <div className="bars">
      {data.map((d, i) => (
        <div className="bar-row" key={i}>
          <div className="bar-label">{d.label}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(d.value / max) * 100}%`, background: d.color || color || 'var(--accent)' }} />
          </div>
          <div className="bar-value">
            {Number.isInteger(d.value) ? d.value : d.value.toFixed(1)}
            {unit}
          </div>
        </div>
      ))}
    </div>
  );
}

export function QualityBadge({ level }: { level?: number }) {
  const s = useSettings();
  if (!level) return null;
  const q = s.quality.find((x) => x.level === level);
  return (
    <Badge color={q?.color} solid>
      {q?.name || `Cấp ${level}`}
    </Badge>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2200);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? <div className="toast">{msg}</div> : null;
  return [node, setMsg] as const;
}

export function confirmAsk(msg: string) {
  return window.confirm(msg);
}

export function useAssets() {
  return useLiveQuery(() => db.assets.toArray(), [], []) || [];
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { db, getSettings } from './db';
import { checkPin, checkRecovery, hasPin, makeRecoveryCode, setPin } from './lib/auth';
import { pmDue, daysFromToday } from './lib/util';
import { QrScanner } from './components/widgets';
import Dashboard from './pages/Dashboard';
import { AssetsPage, AssetDetail, AssetForm, WorkshopsPage } from './pages/Assets';
import { WorkPage, PmPlanForm, PmPlanDetail, PmExecute, WoForm } from './pages/Work';
import { PartsPage, PartForm, PartDetail } from './pages/Parts';
import { MorePage, KpiPage, OeePage } from './pages/Kpi';
import { SafetyPage, PeoplePage, InspectionForm } from './pages/Safety';
import { SettingsPage, DataPage, LabelsPage } from './pages/Settings';
import { StatsPage } from './pages/Stats';

// ---------------- Lock screen ----------------
function Keypad({ onDigit, onDel, extra }: { onDigit: (d: string) => void; onDel: () => void; extra?: React.ReactNode }) {
  return (
    <div className="keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
        <button key={d} onClick={() => onDigit(d)}>
          {d}
        </button>
      ))}
      {extra || <span />}
      <button onClick={() => onDigit('0')}>0</button>
      <button className="ghost" onClick={onDel}>
        Xóa
      </button>
    </div>
  );
}

function PinDots({ n, shake }: { n: number; shake: boolean }) {
  return (
    <div className={'dots' + (shake ? ' shake' : '')}>
      {Array.from({ length: 6 }).map((_, i) => (
        <span key={i} className={i < n ? 'on' : ''} />
      ))}
    </div>
  );
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPinV] = useState('');
  const [shake, setShake] = useState(false);
  const [fails, setFails] = useState(0);
  const [wait, setWait] = useState(0);
  const [recover, setRecover] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const digit = async (d: string) => {
    if (wait > 0) return;
    const p = pin + d;
    setPinV(p);
    if (p.length === 6) {
      if (await checkPin(p)) {
        onUnlock();
      } else {
        const f = fails + 1;
        setFails(f);
        setShake(true);
        setTimeout(() => {
          setShake(false);
          setPinV('');
        }, 400);
        if (f >= 5) setWait(30 * Math.pow(2, f - 5));
      }
    }
  };
  if (recover)
    return (
      <div className="lock">
        <h2>Khôi phục bằng mã</h2>
        <p>Nhập mã khôi phục 12 ký tự đã lưu khi tạo PIN.</p>
        <input className="recovery" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" />
        <div className="btn-row" style={{ width: 300 }}>
          <button className="btn gray" onClick={() => setRecover(false)}>
            Hủy
          </button>
          <button
            className="btn"
            onClick={async () => {
              if (await checkRecovery(code)) {
                await db.settings.bulkDelete(['pinHash', 'pinSalt', 'recoveryHash']);
                onUnlock();
                alert('Đã gỡ PIN. Hãy tạo PIN mới trong Cài đặt.');
              } else alert('Mã khôi phục không đúng.');
            }}
          >
            Xác nhận
          </button>
        </div>
      </div>
    );
  return (
    <div className="lock">
      <div style={{ fontSize: 44 }}>🔒</div>
      <h2>Nhập mã PIN</h2>
      <p>{wait > 0 ? `Nhập sai nhiều lần. Thử lại sau ${wait} giây.` : 'Quản lý thiết bị'}</p>
      <PinDots n={pin.length} shake={shake} />
      <Keypad
        onDigit={digit}
        onDel={() => setPinV(pin.slice(0, -1))}
        extra={
          <button className="ghost" onClick={() => setRecover(true)}>
            Quên?
          </button>
        }
      />
    </div>
  );
}

export function PinSetup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [step, setStep] = useState<'enter' | 'confirm' | 'code'>('enter');
  const [first, setFirst] = useState('');
  const [pin, setPinV] = useState('');
  const [shake, setShake] = useState(false);
  const [code] = useState(makeRecoveryCode);
  const digit = async (d: string) => {
    const p = pin + d;
    setPinV(p);
    if (p.length < 6) return;
    if (step === 'enter') {
      setFirst(p);
      setPinV('');
      setStep('confirm');
    } else if (step === 'confirm') {
      if (p === first) {
        await setPin(p, code);
        setStep('code');
      } else {
        setShake(true);
        setTimeout(() => {
          setShake(false);
          setPinV('');
          setStep('enter');
        }, 400);
      }
    }
  };
  if (step === 'code')
    return (
      <div className="lock">
        <div style={{ fontSize: 44 }}>🗝️</div>
        <h2>Mã khôi phục</h2>
        <p>Ghi mã này ra giấy và cất giữ an toàn. Đây là cách duy nhất mở app nếu quên PIN.</p>
        <div className="recovery">{code}</div>
        <button className="btn" style={{ width: 280, marginTop: 16 }} onClick={onDone}>
          Tôi đã ghi lại mã
        </button>
      </div>
    );
  return (
    <div className="lock">
      <div style={{ fontSize: 44 }}>🛡️</div>
      <h2>{step === 'enter' ? 'Tạo mã PIN 6 số' : 'Nhập lại mã PIN'}</h2>
      <p>App tự khóa khi không dùng. Dữ liệu chỉ lưu trên iPhone này.</p>
      <PinDots n={pin.length} shake={shake} />
      <Keypad
        onDigit={digit}
        onDel={() => setPinV(pin.slice(0, -1))}
        extra={
          onCancel ? (
            <button className="ghost" onClick={onCancel}>
              Hủy
            </button>
          ) : undefined
        }
      />
    </div>
  );
}

// ---------------- Shell ----------------
function useAlertCount() {
  return (
    useLiveQuery(async () => {
      const s = await getSettings();
      const [plans, assets, inspections, people] = await Promise.all([db.pmPlans.toArray(), db.assets.toArray(), db.inspections.toArray(), db.people.toArray()]);
      const byId = new Map(assets.map((a) => [a.id!, a]));
      const overdue = plans.filter((p) => p.active && byId.get(p.assetId)?.status !== 'retired' && pmDue(p, byId.get(p.assetId), s.dueSoonDays).state === 'overdue').length;
      const latest = new Map<number, string>();
      for (const i of inspections) if (!latest.has(i.assetId) || latest.get(i.assetId)! < i.nextDate) latest.set(i.assetId, i.nextDate);
      const strictExpired = assets.filter((a) => a.strict && a.status !== 'retired' && (!latest.has(a.id!) || daysFromToday(latest.get(a.id!)) < 0)).length;
      const certExpired = people.filter((p) => p.certExpiry && daysFromToday(p.certExpiry) < 0).length;
      const openWo = await db.workOrders.where('status').notEqual('done').count();
      return { overdue, strictExpired, certExpired, openWo, total: overdue + strictExpired + certExpired };
    }, []) || { overdue: 0, strictExpired: 0, certExpired: 0, openWo: 0, total: 0 }
  );
}

function TabBar() {
  const c = useAlertCount();
  useEffect(() => {
    const n: any = navigator;
    if (n.setAppBadge) {
      if (c.total > 0) n.setAppBadge(c.total).catch(() => {});
      else n.clearAppBadge?.().catch(() => {});
    }
  }, [c.total]);
  const tab = (to: string, icon: string, label: string, dot?: number, end?: boolean) => (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
      <span className="ti">{icon}</span>
      {label}
      {!!dot && <span className="dot">{dot}</span>}
    </NavLink>
  );
  return (
    <nav className="tabbar no-print">
      {tab('/', '◉', 'Tổng quan', c.total, true)}
      {tab('/assets', '⚙︎', 'Thiết bị')}
      {tab('/work', '🛠', 'Công việc', c.overdue + c.openWo)}
      {tab('/parts', '📦', 'Kho')}
      {tab('/more', '☰', 'Thêm')}
    </nav>
  );
}

export const ScanContext = { open: () => {} };

function ScanHost() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  ScanContext.open = () => setOpen(true);
  if (!open) return null;
  return (
    <QrScanner
      onClose={() => setOpen(false)}
      onResult={async (text) => {
        setOpen(false);
        const code = text.startsWith('TB:') ? text.slice(3) : text;
        const a = await db.assets.where('code').equals(code.trim()).first();
        if (a) nav(`/assets/${a.id}`);
        else alert(`Không tìm thấy thiết bị có mã: ${code}`);
      }}
    />
  );
}

function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div className="alert info no-print" style={{ position: 'fixed', left: 12, right: 12, top: 'calc(var(--safe-top) + 56px)', zIndex: 60 }}>
      <div className="grow">
        <b>Có phiên bản mới</b>
        Dữ liệu không bị ảnh hưởng khi cập nhật.
      </div>
      <button className="btn small" onClick={() => setNeedRefresh(false)}>
        Để sau
      </button>
      <button className="btn small" onClick={() => updateServiceWorker(true)}>
        Cập nhật
      </button>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState<'loading' | 'setup' | 'locked' | 'open'>('loading');
  const lastActive = useRef(Date.now());
  const lockMin = useRef(5);

  useEffect(() => {
    (async () => {
      try {
        if (navigator.storage?.persist) await navigator.storage.persist();
      } catch {}
      const s = await getSettings();
      lockMin.current = s.autoLockMin;
      setState((await hasPin()) ? 'locked' : 'setup');
    })();
  }, []);

  const touch = useCallback(() => {
    lastActive.current = Date.now();
  }, []);

  useEffect(() => {
    if (state !== 'open') return;
    const evs = ['pointerdown', 'keydown', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const check = async () => {
      const s = await getSettings();
      lockMin.current = s.autoLockMin;
      if (s.pinHash && lockMin.current > 0 && Date.now() - lastActive.current > lockMin.current * 60000) setState('locked');
    };
    const iv = setInterval(check, 15000);
    const vis = () => {
      if (document.visibilityState === 'visible') check();
      else lastActive.current = Math.min(lastActive.current, Date.now());
    };
    document.addEventListener('visibilitychange', vis);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(iv);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [state, touch]);

  if (state === 'loading') return null;
  if (state === 'setup')
    return (
      <PinSetup
        onDone={() => {
          lastActive.current = Date.now();
          setState('open');
        }}
      />
    );
  if (state === 'locked')
    return (
      <LockScreen
        onUnlock={() => {
          lastActive.current = Date.now();
          setState('open');
        }}
      />
    );

  return (
    <HashRouter>
      <div className="app">
        <UpdatePrompt />
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/assets" element={<AssetsPage />} />
          <Route path="/workshops" element={<WorkshopsPage />} />
          <Route path="/assets/new" element={<AssetForm />} />
          <Route path="/assets/:id" element={<AssetDetail />} />
          <Route path="/assets/:id/edit" element={<AssetForm />} />
          <Route path="/work" element={<WorkPage />} />
          <Route path="/pm/new" element={<PmPlanForm />} />
          <Route path="/pm/:id" element={<PmPlanDetail />} />
          <Route path="/pm/:id/edit" element={<PmPlanForm />} />
          <Route path="/pm/:id/do" element={<PmExecute />} />
          <Route path="/pm/record/:recordId" element={<PmExecute />} />
          <Route path="/wo/new" element={<WoForm />} />
          <Route path="/wo/:id" element={<WoForm />} />
          <Route path="/parts" element={<PartsPage />} />
          <Route path="/parts/new" element={<PartForm />} />
          <Route path="/parts/:id" element={<PartDetail />} />
          <Route path="/parts/:id/edit" element={<PartForm />} />
          <Route path="/more" element={<MorePage />} />
          <Route path="/kpi" element={<KpiPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/oee" element={<OeePage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/safety/inspection/new" element={<InspectionForm />} />
          <Route path="/safety/inspection/:id" element={<InspectionForm />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="/labels" element={<LabelsPage />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
        <ScanHost />
        <TabBar />
      </div>
    </HashRouter>
  );
}

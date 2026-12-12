import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import QRCode from 'qrcode';
import {
  db, LEVEL_NAMES, STATUS_NAMES, WO_STATUS_NAMES, now, today,
  type Asset, type AssetStatus, type Level, type Accessory, type BomItem
} from '../db';
import { Page, Section, Row, Field, Toggle, Badge, Empty, Segmented, Sheet, SearchBox, QualityBadge, useSettings, useToast } from '../components/ui';
import { Files, AssetSelect, CatalogSelect } from '../components/widgets';
import { buildPathMap, deleteAssetCascade, fmtDate, fmtDateTime, fmtNum, pmDue, daysFromToday, yearOf, opYearOf, ageFrom } from '../lib/util';
import { assetKpi } from '../lib/kpi';
import { STATUS_COLORS, dueText } from './Dashboard';
import { ScanContext } from '../App';

const LVL_ICON: Record<Level, string> = { 1: '🏭', 2: '⛓', 3: '⚙︎', 4: '🔩' };

export function LevelIcon({ level }: { level: Level }) {
  return <div className={`lvl lvl${level}`}>{LVL_ICON[level]}</div>;
}

// ===================== List / tree =====================
export function AssetsPage() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const parent = sp.get('parent') ? Number(sp.get('parent')) : null;
  const filter = sp.get('f') || '';
  const [q, setQ] = useState('');
  const assets = useLiveQuery(() => db.assets.toArray(), []) || [];
  const { byId, pathOf } = useMemo(() => buildPathMap(assets), [assets]);
  const childCount = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of assets) if (a.parentId != null) m.set(a.parentId, (m.get(a.parentId) || 0) + 1);
    return m;
  }, [assets]);
  const crumbs: Asset[] = [];
  let cur = parent;
  while (cur != null) {
    const a = byId.get(cur);
    if (!a) break;
    crumbs.unshift(a);
    cur = a.parentId;
  }
  const searching = q.trim() || filter;
  let list: Asset[];
  if (searching) {
    const t = q.toLowerCase();
    list = assets.filter(
      (a) =>
        (!t || [a.code, a.name, a.model, a.serial, a.manufacturer, a.category, a.origin, a.equipGroup, a.year].join(' ').toLowerCase().includes(t)) &&
        (filter !== 'broken' || a.status === 'broken' || a.status === 'stopped') &&
        (filter !== 'strict' || a.strict)
    );
  } else list = assets.filter((a) => a.parentId === parent);
  list.sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  const parentAsset = parent != null ? byId.get(parent) : undefined;
  const nextLevel = (parentAsset ? Math.min(4, parentAsset.level + 1) : 1) as Level;

  return (
    <Page
      title={parentAsset ? parentAsset.name : 'Thiết bị'}
      large={!parentAsset}
      back={parentAsset ? true : undefined}
      right={
        <>
          <button className="icon-btn" onClick={() => ScanContext.open()}>
            ⌗
          </button>
          <button className="icon-btn" onClick={() => nav(`/assets/new?level=${nextLevel}${parent != null ? `&parent=${parent}` : ''}`)}>
            ＋
          </button>
        </>
      }
    >
      <SearchBox value={q} onChange={setQ} placeholder="Tìm mã, tên, model, serial…" />
      <Segmented
        value={filter as any}
        onChange={(v) => {
          const n = new URLSearchParams(sp);
          if (v) n.set('f', v);
          else n.delete('f');
          setSp(n, { replace: true });
        }}
        options={[
          { value: '', label: 'Cây thiết bị' },
          { value: 'broken', label: 'Đang hỏng' },
          { value: 'strict', label: 'Nghiêm ngặt ATLĐ' }
        ]}
      />
      {!searching && crumbs.length > 0 && (
        <div className="crumbs">
          <button onClick={() => setSp({})}>Tất cả</button>
          {crumbs.map((c) => (
            <span key={c.id}>
              › <button onClick={() => setSp({ parent: String(c.id) })}>{c.name}</button>
            </span>
          ))}
        </div>
      )}
      {!parentAsset && !searching && (
        <div className="group" style={{ marginBottom: 12 }}>
          <Row left={<LevelIcon level={1} />} title="Danh mục xưởng" sub="Thêm, sửa xưởng và người phụ trách" onClick={() => nav('/workshops')} />
        </div>
      )}
      {parentAsset && !searching && (
        <div className="group" style={{ marginBottom: 12 }}>
          <Row title={`Mở hồ sơ ${LEVEL_NAMES[parentAsset.level].toLowerCase()} "${parentAsset.name}"`} left={<LevelIcon level={parentAsset.level} />} onClick={() => nav(`/assets/${parentAsset.id}`)} />
        </div>
      )}
      <div className="group">
        {list.map((a) => (
          <Row
            key={a.id}
            left={<LevelIcon level={a.level} />}
            title={
              <>
                {a.name} {a.strict && <Badge color="var(--purple)">ATLĐ</Badge>}
              </>
            }
            sub={
              <>
                <span className="status-dot" style={{ background: STATUS_COLORS[a.status] }} />
                {a.code} · {STATUS_NAMES[a.status]}
                {searching ? ` — ${pathOf(a.parentId) || 'Gốc'}` : ''}
                {a.qualityLevel ? ' · ' : ''}
                {a.qualityLevel ? <QualityBadge level={a.qualityLevel} /> : null}
              </>
            }
            value={childCount.get(a.id!) ? childCount.get(a.id!) : undefined}
            onClick={() => (!searching && a.level < 4 && childCount.get(a.id!) ? setSp({ parent: String(a.id) }) : nav(`/assets/${a.id}`))}
          />
        ))}
        {!list.length && (
          <Empty>
            {searching ? 'Không có kết quả' : parentAsset ? `Chưa có ${LEVEL_NAMES[nextLevel].toLowerCase()} nào.` : 'Chưa có xưởng nào. Bấm ＋ để tạo xưởng đầu tiên.'}
          </Empty>
        )}
      </div>
      {!searching && (
        <button className="btn block" style={{ marginTop: 14 }} onClick={() => nav(`/assets/new?level=${nextLevel}${parent != null ? `&parent=${parent}` : ''}`)}>
          ＋ Thêm {LEVEL_NAMES[nextLevel].toLowerCase()}
        </button>
      )}
    </Page>
  );
}

// ===================== Form =====================
export function AssetForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const s = useSettings();
  const people = useLiveQuery(() => db.people.toArray(), []) || [];
  const all = useLiveQuery(() => db.assets.toArray(), []) || [];
  const [newWs, setNewWs] = useState<{ code: string; name: string } | null>(null);
  const [a, setA] = useState<Asset | null>(null);
  const [toast, setToast] = useToast();
  useEffect(() => {
    (async () => {
      if (id) setA((await db.assets.get(Number(id))) || null);
      else {
        const level = Number(sp.get('level') || 1) as Level;
        const parentId = sp.get('parent') ? Number(sp.get('parent')) : null;
        const parent = parentId ? await db.assets.get(parentId) : undefined;
        setA({
          level,
          parentId,
          code: '',
          name: '',
          status: 'running',
          qualityLevel: level >= 3 ? 2 : undefined,
          location: parent?.location,
          hoursPerDay: s.hoursPerDay,
          createdAt: now(),
          updatedAt: now()
        });
      }
    })();
  }, [id]);
  if (!a) return <Page title="…" back children={null} />;
  const set = (p: Partial<Asset>) => setA({ ...a, ...p });
  const isEquip = a.level >= 3;
  const byId = new Map(all.map((x) => [x.id!, x]));
  const rootOf = (pid: number | null | undefined) => {
    let cur = pid ?? null;
    let g = 0;
    while (cur != null && g++ < 10) {
      const x = byId.get(cur);
      if (!x) return null;
      if (x.level === 1) return x.id!;
      cur = x.parentId;
    }
    return null;
  };
  const workshops = all.filter((x) => x.level === 1).sort((x, y) => x.code.localeCompare(y.code, 'vi', { numeric: true }));
  const wsId = rootOf(a.parentId);
  const inWs = (x: Asset) => wsId != null && rootOf(x.id) === wsId;
  const parentChoices = all
    .filter((x) => x.id !== a.id && x.level > 1 && x.level < a.level && inWs(x) && (a.level !== 3 || x.level === 2) && (a.level !== 4 || x.level === 3))
    .sort((x, y) => x.code.localeCompare(y.code, 'vi', { numeric: true }));
  const save = async () => {
    if (!a.code.trim() || !a.name.trim()) return setToast('Cần nhập mã và tên');
    if (a.level > 1 && wsId == null) return setToast('Chọn xưởng chủ quản');
    if (a.level === 4 && byId.get(a.parentId!)?.level !== 3) return setToast('Chọn thiết bị chứa cụm này');
    const y1 = yearOf(a.year), y2 = opYearOf(a), ny = new Date().getFullYear();
    if ((y1 && y1 > ny) || (y2 && y2 > ny)) return setToast('Năm không được lớn hơn năm hiện tại');
    if (y1 && y2 && y2 < y1) return setToast('Năm vận hành phải sau năm sản xuất');
    const dup = await db.assets.where('code').equals(a.code.trim()).first();
    if (dup && dup.id !== a.id) return setToast('Mã đã tồn tại');
    const rec = { ...a, code: a.code.trim(), name: a.name.trim(), updatedAt: now() };
    if (a.id) {
      const old = await db.assets.get(a.id);
      await db.assets.put(rec);
      if (old?.qualityLevel !== rec.qualityLevel && rec.qualityLevel)
        await db.quality.add({ assetId: a.id, date: today(), from: old?.qualityLevel, to: rec.qualityLevel, reason: 'Sửa trong hồ sơ' });
      nav(-1);
    } else {
      const newId = await db.assets.add(rec);
      if (rec.qualityLevel) await db.quality.add({ assetId: newId, date: today(), to: rec.qualityLevel, reason: 'Khởi tạo hồ sơ' });
      nav(`/assets/${newId}`, { replace: true });
    }
  };
  return (
    <Page title={a.id ? 'Sửa hồ sơ' : `Thêm ${LEVEL_NAMES[a.level].toLowerCase()}`} back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <Section title="Thông tin chung">
        <Field label="Cấp">
          <select value={a.level} onChange={(e) => set({ level: Number(e.target.value) as Level })}>
            {([1, 2, 3, 4] as Level[]).map((l) => (
              <option key={l} value={l}>
                {LEVEL_NAMES[l]}
              </option>
            ))}
          </select>
        </Field>
        {a.level > 1 && (
          <Field label="Xưởng chủ quản">
            <select
              value={wsId ?? ''}
              onChange={(e) => {
                if (e.target.value === '__new') return setNewWs({ code: '', name: '' });
                const w = e.target.value ? Number(e.target.value) : null;
                const ws = w != null ? byId.get(w) : undefined;
                set({ parentId: w, location: a.location || ws?.location });
              }}
            >
              <option value="">— Chọn xưởng —</option>
              {workshops.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
              <option value="__new">＋ Tạo xưởng mới…</option>
            </select>
          </Field>
        )}
        {a.level > 2 && wsId != null && (
          <Field label={a.level === 3 ? 'Thuộc dây chuyền (để trống nếu thiết bị độc lập)' : 'Thuộc thiết bị'}>
            <select value={a.parentId !== wsId ? a.parentId ?? '' : ''} onChange={(e) => set({ parentId: e.target.value ? Number(e.target.value) : wsId })}>
              <option value="">{a.level === 3 ? '— Trực thuộc xưởng —' : '— Chọn thiết bị —'}</option>
              {parentChoices.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.code} · {x.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Mã (dùng cho tem QR)">
          <input value={a.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="VD: X1-L2-MEP01" autoCapitalize="characters" />
        </Field>
        <Field label="Tên">
          <input value={a.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {a.level === 1 && (
          <div className="two">
            <Field label="Quản đốc / người phụ trách">
              <input value={a.manager || ''} onChange={(e) => set({ manager: e.target.value })} />
            </Field>
            <Field label="Điện thoại nội bộ">
              <input value={a.phone || ''} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
            </Field>
          </div>
        )}
        <Field label="Trạng thái">
          <select value={a.status} onChange={(e) => set({ status: e.target.value as AssetStatus })}>
            {Object.entries(STATUS_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Vị trí">
          <input value={a.location || ''} onChange={(e) => set({ location: e.target.value })} />
        </Field>
      </Section>

      {isEquip && (
        <Section title="Kỹ thuật">
          <Field label="Cấp chất lượng">
            <select value={a.qualityLevel || ''} onChange={(e) => set({ qualityLevel: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">—</option>
              {s.quality.map((q) => (
                <option key={q.level} value={q.level}>
                  {q.name} – {q.desc}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Số serial">
            <input value={a.serial || ''} onChange={(e) => set({ serial: e.target.value })} />
          </Field>
        </Section>
      )}

      {isEquip && (
        <Section
          title="Chủng loại, xuất xứ, niên hạn"
          footer={(() => {
            const sx = ageFrom(yearOf(a.year));
            const vh = ageFrom(opYearOf(a));
            return sx != null || vh != null ? `Tuổi thiết bị: ${sx != null ? `${sx} năm từ khi sản xuất` : '—'} · ${vh != null ? `${vh} năm vận hành` : '—'}` : 'Danh mục nhóm, chủng loại, xuất xứ sửa được ở Cài đặt.';
          })()}
        >
          <Field label="Nhóm thiết bị">
            <CatalogSelect value={a.equipGroup} onChange={(v) => set({ equipGroup: v })} options={s.groups} settingKey="groups" addLabel="Tên nhóm thiết bị mới" />
          </Field>
          <Field label="Chủng loại">
            <CatalogSelect value={a.category} onChange={(v) => set({ category: v })} options={s.categories} settingKey="categories" addLabel="Tên chủng loại mới" />
          </Field>
          <div className="two">
            <Field label="Xuất xứ (nước sản xuất)">
              <CatalogSelect value={a.origin} onChange={(v) => set({ origin: v })} options={s.origins} settingKey="origins" addLabel="Tên nước / xuất xứ mới" />
            </Field>
            <Field label="Hãng sản xuất">
              <input value={a.manufacturer || ''} onChange={(e) => set({ manufacturer: e.target.value })} />
            </Field>
          </div>
          <div className="two">
            <Field label="Model / ký hiệu">
              <input value={a.model || ''} onChange={(e) => set({ model: e.target.value })} />
            </Field>
            <Field label="Hình thức tiếp nhận">
              <CatalogSelect value={a.source} onChange={(v) => set({ source: v })} options={s.sources} settingKey="sources" />
            </Field>
          </div>
          <div className="two">
            <Field label="Năm sản xuất">
              <input value={a.year || ''} inputMode="numeric" placeholder="VD: 2012" onChange={(e) => set({ year: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) })} />
            </Field>
            <Field label="Năm đưa vào vận hành">
              <input value={a.opYear || ''} inputMode="numeric" placeholder="VD: 2014" onChange={(e) => set({ opYear: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) })} />
            </Field>
          </div>
          <Field label="Ngày đưa vào vận hành (nếu biết chính xác)">
            <input type="date" value={a.commissionDate || ''} onChange={(e) => set({ commissionDate: e.target.value, opYear: e.target.value ? e.target.value.slice(0, 4) : a.opYear })} />
          </Field>
        </Section>
      )}

      {isEquip && (
        <Section title="Vận hành">
          <div className="two">
            <Field label="Giờ vận hành KH / ngày">
              <input type="number" inputMode="decimal" value={a.hoursPerDay ?? ''} onChange={(e) => set({ hoursPerDay: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
            <Field label="Đồng hồ giờ chạy hiện tại">
              <input type="number" inputMode="decimal" value={a.runHours ?? ''} onChange={(e) => set({ runHours: e.target.value ? Number(e.target.value) : undefined, runHoursAt: today() })} />
            </Field>
          </div>
          <Field label="Thông số kỹ thuật">
            <textarea value={a.specs || ''} onChange={(e) => set({ specs: e.target.value })} placeholder="Công suất, điện áp, PLC, biến tần, servo…" />
          </Field>
        </Section>
      )}

      {a.level <= 3 && (
        <Section title="OEE" footer="Bật cho dây chuyền/thiết bị nút cổ chai cần theo dõi OEE.">
          <Toggle label="Theo dõi OEE" checked={!!a.oeeEnabled} onChange={(v) => set({ oeeEnabled: v })} />
          {a.oeeEnabled && (
            <Field label="Cycle time chuẩn (giây / sản phẩm)">
              <input type="number" inputMode="decimal" value={a.idealCycleSec ?? ''} onChange={(e) => set({ idealCycleSec: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          )}
        </Section>
      )}

      {isEquip && (
        <Section title="An toàn lao động">
          <Toggle label="Thiết bị có yêu cầu nghiêm ngặt về ATLĐ" checked={!!a.strict} onChange={(v) => set({ strict: v })} />
          {a.strict && (
            <>
              <Field label="Nhóm thiết bị">
                <select value={a.strictGroup || ''} onChange={(e) => set({ strictGroup: e.target.value })}>
                  <option value="">—</option>
                  {s.strictGroups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </Field>
              <Field label="Số đăng ký">
                <input value={a.registrationNo || ''} onChange={(e) => set({ registrationNo: e.target.value })} />
              </Field>
              <Field label="Người được giao vận hành">
                <div className="badges">
                  {people.map((p) => {
                    const on = a.operatorIds?.includes(p.id!);
                    return (
                      <button
                        type="button"
                        key={p.id}
                        className="badge"
                        style={{ '--c': on ? 'var(--accent)' : 'var(--muted)', border: 0, padding: '6px 10px', fontSize: 14 } as any}
                        onClick={() => set({ operatorIds: on ? a.operatorIds!.filter((x) => x !== p.id) : [...(a.operatorIds || []), p.id!] })}
                      >
                        {on ? '✓ ' : ''}
                        {p.name}
                      </button>
                    );
                  })}
                  {!people.length && <span className="muted">Thêm nhân sự ở Thêm › Nhân sự & chứng chỉ</span>}
                </div>
              </Field>
            </>
          )}
        </Section>
      )}

      <Section title="Ghi chú">
        <Field label="Ghi chú">
          <textarea value={a.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </Section>
      <Sheet open={!!newWs} onClose={() => setNewWs(null)} title="Tạo xưởng mới">
        {newWs && (
          <>
            <div className="group">
              <Field label="Mã xưởng">
                <input value={newWs.code} autoFocus autoCapitalize="characters" onChange={(e) => setNewWs({ ...newWs, code: e.target.value.toUpperCase() })} placeholder="VD: X1" />
              </Field>
              <Field label="Tên xưởng">
                <input value={newWs.name} onChange={(e) => setNewWs({ ...newWs, name: e.target.value })} />
              </Field>
            </div>
            <button
              className="btn block"
              style={{ marginTop: 14 }}
              onClick={async () => {
                const code = newWs.code.trim();
                if (!code || !newWs.name.trim()) return;
                if (await db.assets.where('code').equals(code).first()) return alert('Mã đã tồn tại');
                const wid = await db.assets.add({ level: 1, parentId: null, code, name: newWs.name.trim(), status: 'running', createdAt: now(), updatedAt: now() });
                set({ parentId: wid });
                setNewWs(null);
              }}
            >
              Tạo và chọn
            </button>
          </>
        )}
      </Sheet>
      <button className="btn block" onClick={save}>
        Lưu
      </button>
      {a.id && (
        <button
          className="btn block red"
          style={{ marginTop: 12 }}
          onClick={async () => {
            const n = (await db.assets.where('parentId').equals(a.id!).count());
            if (!confirm(`Xóa "${a.name}"${n ? ` và toàn bộ ${n} cấp con` : ''} cùng lịch sử bảo trì, sửa chữa? Không thể hoàn tác.`)) return;
            await deleteAssetCascade(a.id!);
            nav('/assets', { replace: true });
          }}
        >
          Xóa
        </button>
      )}
    </Page>
  );
}

// ===================== Detail =====================
type Tab = 'info' | 'pm' | 'wo' | 'acc' | 'atld' | 'docs' | 'ql';

export function AssetDetail() {
  const { id } = useParams();
  const aid = Number(id);
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'info';
  const s = useSettings();
  const a = useLiveQuery(() => db.assets.get(aid), [aid]);
  const all = useLiveQuery(() => db.assets.toArray(), []) || [];
  const { pathOf } = useMemo(() => buildPathMap(all), [all]);
  const children = all.filter((x) => x.parentId === aid);
  if (a === undefined) return <Page title="…" back children={null} />;
  if (!a) return <Page title="Không tìm thấy" back children={<Empty>Thiết bị đã bị xóa.</Empty>} />;
  const tabs: { value: Tab; label: string }[] = [
    { value: 'info', label: 'Hồ sơ' },
    { value: 'pm', label: 'Bảo trì' },
    { value: 'wo', label: 'Sửa chữa' },
    { value: 'acc', label: 'Phụ kiện' },
    ...(a.strict ? [{ value: 'atld' as Tab, label: 'ATLĐ' }] : []),
    { value: 'docs', label: 'Tài liệu' },
    { value: 'ql', label: 'Chất lượng' }
  ];
  return (
    <Page title={a.code} back right={<button className="link" onClick={() => nav(`/assets/${aid}/edit`)}>Sửa</button>}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', margin: '6px 0 4px' }}>
        <LevelIcon level={a.level} />
        <div className="grow">
          <div style={{ fontSize: 20, fontWeight: 700 }}>{a.name}</div>
          <div className="muted" style={{ fontSize: 13 }}>
            {LEVEL_NAMES[a.level]} · {pathOf(a.parentId) || 'Gốc'}
          </div>
        </div>
      </div>
      <div className="badges" style={{ marginBottom: 6 }}>
        <Badge color={STATUS_COLORS[a.status]} solid>
          {STATUS_NAMES[a.status]}
        </Badge>
        <QualityBadge level={a.qualityLevel} />
        {a.strict && <Badge color="var(--purple)">Nghiêm ngặt ATLĐ</Badge>}
        {a.oeeEnabled && <Badge color="var(--accent)">OEE</Badge>}
      </div>
      <Segmented value={tab} options={tabs} onChange={(v) => setSp({ tab: v }, { replace: true })} />
      {tab === 'info' && <InfoTab a={a} childCount={children.length} />}
      {tab === 'pm' && <PmTab a={a} soon={s.dueSoonDays} />}
      {tab === 'wo' && <WoTab a={a} />}
      {tab === 'acc' && <AccTab a={a} />}
      {tab === 'atld' && <AtldTab a={a} />}
      {tab === 'docs' && (
        <Section title="Tài liệu, bản vẽ, hướng dẫn (PDF, ảnh)" footer="Tệp lưu trong iPhone. Nên giữ mỗi tệp dưới 10 MB.">
          <Files ownerType="doc" ownerId={a.id} accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" label="Thêm tệp" />
        </Section>
      )}
      {tab === 'ql' && <QualityTab a={a} />}
      {children.length > 0 && tab === 'info' && (
        <Section title={`${LEVEL_NAMES[Math.min(4, a.level + 1) as Level]} trực thuộc (${children.length})`}>
          {children.map((c) => (
            <Row key={c.id} left={<LevelIcon level={c.level} />} title={c.name} sub={`${c.code} · ${STATUS_NAMES[c.status]}`} onClick={() => nav(`/assets/${c.id}`)} />
          ))}
        </Section>
      )}
      {a.level < 4 && tab === 'info' && (
        <button className="btn block gray" onClick={() => nav(`/assets/new?level=${a.level + 1}&parent=${a.id}`)}>
          ＋ Thêm {LEVEL_NAMES[(a.level + 1) as Level].toLowerCase()} trực thuộc
        </button>
      )}
    </Page>
  );
}

function InfoTab({ a, childCount }: { a: Asset; childCount: number }) {
  const nav = useNavigate();
  const [qr, setQr] = useState('');
  const [hoursOpen, setHoursOpen] = useState(false);
  const [hours, setHours] = useState<string>('');
  const kpi = useLiveQuery(() => assetKpi(a, 365), [a.id, a.updatedAt]);
  useEffect(() => {
    QRCode.toDataURL('TB:' + a.code, { margin: 1, width: 240 }).then(setQr);
  }, [a.code]);
  return (
    <>
      <div className="btn-row">
        <button className="btn red" onClick={() => nav(`/wo/new?asset=${a.id}`)}>
          ⚠︎ Báo hỏng
        </button>
        <button className="btn" onClick={() => { setHours(String(a.runHours ?? '')); setHoursOpen(true); }}>
          ⏱ Giờ chạy
        </button>
      </div>
      {a.level >= 3 && kpi && (
        <Section title="KPI 12 tháng">
          <div className="gauge">
            <div>
              <b>{kpi.failures}</b>
              <small>Lần hỏng</small>
            </div>
            <div>
              <b>{kpi.mtbf === Infinity ? '–' : fmtNum(kpi.mtbf)}</b>
              <small>MTBF (giờ)</small>
            </div>
            <div>
              <b>{fmtNum(kpi.mttr, 1)}</b>
              <small>MTTR (giờ)</small>
            </div>
            <div>
              <b>{fmtNum(kpi.availability * 100, 1)}%</b>
              <small>Availability</small>
            </div>
          </div>
        </Section>
      )}
      <Section title="Thông tin">
        <dl className="kv">
          <dt>Mã</dt>
          <dd className="mono">{a.code}</dd>
          {a.equipGroup && (<><dt>Nhóm</dt><dd>{a.equipGroup}</dd></>)}
          {a.category && (<><dt>Chủng loại</dt><dd>{a.category}</dd></>)}
          {a.origin && (<><dt>Xuất xứ</dt><dd>{a.origin}</dd></>)}
          {a.manufacturer && (<><dt>Hãng</dt><dd>{a.manufacturer}</dd></>)}
          {a.source && (<><dt>Hình thức tiếp nhận</dt><dd>{a.source}</dd></>)}
          {a.model && (<><dt>Model</dt><dd>{a.model}</dd></>)}
          {a.serial && (<><dt>Serial</dt><dd>{a.serial}</dd></>)}
          {a.year && (<><dt>Năm SX</dt><dd>{a.year} ({ageFrom(yearOf(a.year))} năm)</dd></>)}
          {opYearOf(a) && (<><dt>Năm vận hành</dt><dd>{a.commissionDate ? fmtDate(a.commissionDate) : opYearOf(a)} ({ageFrom(opYearOf(a))} năm)</dd></>)}
          {a.location && (<><dt>Vị trí</dt><dd>{a.location}</dd></>)}
          {a.manager && (<><dt>Phụ trách</dt><dd>{a.manager}{a.phone ? ` · ${a.phone}` : ''}</dd></>)}
          {a.runHours != null && (<><dt>Giờ chạy</dt><dd>{fmtNum(a.runHours)} h ({fmtDate(a.runHoursAt)})</dd></>)}
          {a.hoursPerDay != null && (<><dt>Giờ VH kế hoạch</dt><dd>{a.hoursPerDay} h/ngày</dd></>)}
          {a.strict && (<><dt>Nhóm ATLĐ</dt><dd>{a.strictGroup || '—'}</dd><dt>Số đăng ký</dt><dd>{a.registrationNo || '—'}</dd></>)}
          {a.oeeEnabled && (<><dt>Cycle time chuẩn</dt><dd>{a.idealCycleSec ?? '—'} s</dd></>)}
          {childCount > 0 && (<><dt>Trực thuộc</dt><dd>{childCount}</dd></>)}
        </dl>
      </Section>
      {a.specs && (
        <Section title="Thông số kỹ thuật">
          <div className="pre">{a.specs}</div>
        </Section>
      )}
      {a.notes && (
        <Section title="Ghi chú">
          <div className="pre">{a.notes}</div>
        </Section>
      )}
      <Section title="Ảnh thiết bị">
        <Files ownerType="asset" ownerId={a.id} capture label="Chụp / chọn" />
      </Section>
      <Section title="Tem QR" footer="Quét bằng nút Quét trong app. In hàng loạt ở Thêm › In tem QR.">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 12 }}>
          {qr && <img src={qr} width={110} height={110} style={{ background: '#fff', borderRadius: 8, padding: 4 }} />}
          <div className="mono">TB:{a.code}</div>
        </div>
      </Section>
      <Sheet open={hoursOpen} onClose={() => setHoursOpen(false)} title="Cập nhật đồng hồ giờ chạy">
        <div className="group">
          <Field label={`Giá trị hiện tại: ${fmtNum(a.runHours)} h`}>
            <input type="number" inputMode="decimal" autoFocus value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        </div>
        <button
          className="btn block"
          style={{ marginTop: 14 }}
          onClick={async () => {
            const v = Number(hours);
            if (isNaN(v)) return;
            if (a.runHours != null && v < a.runHours && !confirm('Giá trị nhỏ hơn số cũ. Vẫn lưu?')) return;
            await db.assets.update(a.id!, { runHours: v, runHoursAt: today(), updatedAt: now() });
            setHoursOpen(false);
          }}
        >
          Lưu
        </button>
      </Sheet>
    </>
  );
}

function PmTab({ a, soon }: { a: Asset; soon: number }) {
  const nav = useNavigate();
  const plans = useLiveQuery(() => db.pmPlans.where('assetId').equals(a.id!).toArray(), [a.id]) || [];
  const recs = useLiveQuery(() => db.pmRecords.where('assetId').equals(a.id!).reverse().sortBy('date'), [a.id]) || [];
  return (
    <>
      <Section title="Kế hoạch bảo trì định kỳ" right={<button className="link" onClick={() => nav(`/pm/new?asset=${a.id}`)}>＋ Thêm</button>}>
        {plans.map((p) => {
          const d = pmDue(p, a, soon);
          return (
            <Row
              key={p.id}
              title={p.title}
              sub={p.active ? dueText(d.daysLeft, d.hoursLeft) : 'Tạm dừng'}
              left={<span className="status-dot" style={{ background: !p.active ? 'var(--muted)' : d.state === 'overdue' ? 'var(--red)' : d.state === 'soon' ? 'var(--orange)' : 'var(--green)' }} />}
              onClick={() => nav(`/pm/${p.id}`)}
            />
          );
        })}
        {!plans.length && <Empty>Chưa có kế hoạch PM</Empty>}
      </Section>
      <Section title="Lịch sử bảo trì">
        {recs.map((r) => {
          const p = plans.find((x) => x.id === r.planId);
          const ng = r.results.filter((x) => !x.ok).length;
          return <Row key={r.id} title={p?.title || 'PM'} sub={`${fmtDate(r.date)} · ${r.performer || ''}${ng ? ` · ${ng} mục không đạt` : ''}`} onClick={() => nav(`/pm/record/${r.id}`)} />;
        })}
        {!recs.length && <Empty>Chưa có</Empty>}
      </Section>
    </>
  );
}

function WoTab({ a }: { a: Asset }) {
  const nav = useNavigate();
  const wos = useLiveQuery(() => db.workOrders.where('assetId').equals(a.id!).reverse().sortBy('reportedAt'), [a.id]) || [];
  return (
    <Section title="Lịch sử sửa chữa, sự cố" right={<button className="link" onClick={() => nav(`/wo/new?asset=${a.id}`)}>＋ Báo hỏng</button>}>
      {wos.map((w) => (
        <Row
          key={w.id}
          title={w.description}
          sub={
            <>
              {w.code} · {fmtDateTime(w.reportedAt)} · {WO_STATUS_NAMES[w.status]} · {w.failureType}
              {w.downtimeMin ? ` · dừng ${fmtNum(w.downtimeMin / 60, 1)} h` : ''} {w.safety && <Badge color="var(--red)">An toàn</Badge>}
            </>
          }
          onClick={() => nav(`/wo/${w.id}`)}
        />
      ))}
      {!wos.length && <Empty>Chưa có sự cố</Empty>}
    </Section>
  );
}

// ---------- Accessories & BOM ----------
function AccTab({ a }: { a: Asset }) {
  const acc = useLiveQuery(() => db.accessories.where('assetId').equals(a.id!).toArray(), [a.id]) || [];
  const bom = useLiveQuery(() => db.bom.where('assetId').equals(a.id!).toArray(), [a.id]) || [];
  const parts = useLiveQuery(() => db.parts.toArray(), []) || [];
  const nav = useNavigate();
  const [edit, setEdit] = useState<Accessory | null>(null);
  const [audit, setAudit] = useState(false);
  const [bomEdit, setBomEdit] = useState<BomItem | null>(null);
  const [q, setQ] = useState('');
  const missing = acc.filter((x) => x.qtyActual < x.qtyDoc).length;
  const lastCheck = acc.reduce<string | undefined>((m, x) => (x.checkedAt && (!m || x.checkedAt > m) ? x.checkedAt : m), undefined);
  return (
    <>
      <Section
        title="Đồng bộ, phụ kiện kèm theo"
        right={
          <span style={{ display: 'flex', gap: 14 }}>
            {acc.length > 0 && <button className="link" onClick={() => setAudit(!audit)}>{audit ? 'Xong' : 'Kiểm kê'}</button>}
            <button className="link" onClick={() => setEdit({ assetId: a.id!, name: '', unit: 'cái', qtyDoc: 1, qtyActual: 1 })}>＋ Thêm</button>
          </span>
        }
        footer={acc.length ? `${missing ? `⚠︎ ${missing} khoản thiếu so với biên bản. ` : 'Đủ theo biên bản. '}${lastCheck ? `Kiểm kê gần nhất ${fmtDate(lastCheck)}.` : 'Chưa kiểm kê.'}` : undefined}
      >
        {acc.map((x) =>
          audit ? (
            <div className="row" key={x.id}>
              <div className="row-main">
                <div className="row-title">{x.name}</div>
                <div className="row-sub">Biên bản: {x.qtyDoc} {x.unit}</div>
              </div>
              <div className="part-use" style={{ border: 0 }}>
                <button className="btn small" onClick={() => db.accessories.update(x.id!, { qtyActual: Math.max(0, x.qtyActual - 1), checkedAt: today() })}>−</button>
                <input
                  type="number"
                  value={x.qtyActual}
                  onChange={(e) => db.accessories.update(x.id!, { qtyActual: Number(e.target.value), checkedAt: today() })}
                  style={{ color: x.qtyActual < x.qtyDoc ? 'var(--red)' : undefined }}
                />
                <button className="btn small" onClick={() => db.accessories.update(x.id!, { qtyActual: x.qtyActual + 1, checkedAt: today() })}>＋</button>
              </div>
            </div>
          ) : (
            <Row
              key={x.id}
              title={
                <>
                  {x.code ? `${x.code} · ` : ''}
                  {x.name}
                </>
              }
              sub={[x.condition, x.location].filter(Boolean).join(' · ') || undefined}
              value={<span style={{ color: x.qtyActual < x.qtyDoc ? 'var(--red)' : undefined }}>{x.qtyActual}/{x.qtyDoc} {x.unit}</span>}
              onClick={() => setEdit(x)}
            />
          )
        )}
        {!acc.length && <Empty>Chưa có. Thêm phụ kiện, dụng cụ, tài liệu bàn giao kèm thiết bị.</Empty>}
      </Section>

      <Section title="Vật tư, phụ tùng thay thế (BOM)" right={<button className="link" onClick={() => setBomEdit({ assetId: a.id!, partId: 0, qty: 1 })}>＋ Thêm</button>} footer="Liên kết với kho. Dùng để chọn nhanh khi sửa chữa/PM và tính dự trù mua.">
        {bom.map((b) => {
          const p = parts.find((x) => x.id === b.partId);
          return (
            <Row
              key={b.id}
              title={p ? `${p.code} · ${p.name}` : 'Phụ tùng đã xóa'}
              sub={`Định mức ${b.qty} ${p?.unit || ''}/lần${b.note ? ' · ' + b.note : ''}`}
              value={<span style={{ color: p && p.stock < p.minStock ? 'var(--red)' : undefined }}>Tồn {p?.stock ?? 0}</span>}
              onClick={() => setBomEdit(b)}
            />
          );
        })}
        {!bom.length && <Empty>Chưa có</Empty>}
      </Section>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Sửa phụ kiện' : 'Thêm phụ kiện'}>
        {edit && (
          <>
            <div className="group">
              <Field label="Tên">
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
              </Field>
              <div className="two">
                <Field label="Mã">
                  <input value={edit.code || ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
                </Field>
                <Field label="ĐVT">
                  <input value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} />
                </Field>
              </div>
              <div className="two">
                <Field label="SL theo biên bản">
                  <input type="number" inputMode="decimal" value={edit.qtyDoc} onChange={(e) => setEdit({ ...edit, qtyDoc: Number(e.target.value) })} />
                </Field>
                <Field label="SL thực có">
                  <input type="number" inputMode="decimal" value={edit.qtyActual} onChange={(e) => setEdit({ ...edit, qtyActual: Number(e.target.value) })} />
                </Field>
              </div>
              <Field label="Tình trạng">
                <input list="conds" value={edit.condition || ''} onChange={(e) => setEdit({ ...edit, condition: e.target.value })} />
                <datalist id="conds">
                  <option value="Tốt" />
                  <option value="Hỏng" />
                  <option value="Cần sửa" />
                  <option value="Mất" />
                </datalist>
              </Field>
              <Field label="Nơi cất giữ">
                <input value={edit.location || ''} onChange={(e) => setEdit({ ...edit, location: e.target.value })} />
              </Field>
              <Field label="Ghi chú">
                <input value={edit.notes || ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
              </Field>
            </div>
            <div className="btn-row">
              {edit.id && (
                <button className="btn red" onClick={async () => { if (confirm('Xóa?')) { await db.accessories.delete(edit.id!); setEdit(null); } }}>
                  Xóa
                </button>
              )}
              <button
                className="btn"
                onClick={async () => {
                  if (!edit.name.trim()) return;
                  await db.accessories.put(edit);
                  setEdit(null);
                }}
              >
                Lưu
              </button>
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={!!bomEdit} onClose={() => setBomEdit(null)} title="Phụ tùng thuộc BOM">
        {bomEdit && (
          <>
            {!bomEdit.id && (
              <>
                <SearchBox value={q} onChange={setQ} />
                <div className="group" style={{ maxHeight: 260, overflowY: 'auto' }}>
                  {parts
                    .filter((p) => !q || (p.code + p.name).toLowerCase().includes(q.toLowerCase()))
                    .map((p) => (
                      <Row key={p.id} title={`${p.code} · ${p.name}`} value={bomEdit.partId === p.id ? '✓' : undefined} chevron={false} onClick={() => setBomEdit({ ...bomEdit, partId: p.id! })} />
                    ))}
                  {!parts.length && (
                    <Empty>
                      Kho chưa có phụ tùng. <button className="link" onClick={() => nav('/parts/new')}>Tạo phụ tùng</button>
                    </Empty>
                  )}
                </div>
              </>
            )}
            <div className="group" style={{ marginTop: 12 }}>
              <Field label="Định mức mỗi lần thay">
                <input type="number" inputMode="decimal" value={bomEdit.qty} onChange={(e) => setBomEdit({ ...bomEdit, qty: Number(e.target.value) })} />
              </Field>
              <Field label="Ghi chú (vị trí lắp…)">
                <input value={bomEdit.note || ''} onChange={(e) => setBomEdit({ ...bomEdit, note: e.target.value })} />
              </Field>
            </div>
            <div className="btn-row">
              {bomEdit.id && (
                <button className="btn red" onClick={async () => { await db.bom.delete(bomEdit.id!); setBomEdit(null); }}>
                  Gỡ khỏi BOM
                </button>
              )}
              <button
                className="btn"
                disabled={!bomEdit.partId}
                onClick={async () => {
                  await db.bom.put(bomEdit);
                  setBomEdit(null);
                }}
              >
                Lưu
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}

// ---------- ATLĐ ----------
function AtldTab({ a }: { a: Asset }) {
  const nav = useNavigate();
  const ins = useLiveQuery(() => db.inspections.where('assetId').equals(a.id!).reverse().sortBy('date'), [a.id]) || [];
  const people = useLiveQuery(() => (a.operatorIds?.length ? db.people.bulkGet(a.operatorIds) : Promise.resolve([] as (import('../db').Person | undefined)[])), [JSON.stringify(a.operatorIds)]) || [];
  const last = ins[0];
  const left = last ? daysFromToday(last.nextDate) : -Infinity;
  const bad = !last || left < 0 || last.result === 'fail';
  return (
    <>
      <div className={'alert' + (bad ? '' : left <= 30 ? ' warn' : ' info')}>
        <span>{bad ? '⛔' : left <= 30 ? '⚠︎' : '✅'}</span>
        <div>
          <b>{!last ? 'Chưa có hồ sơ kiểm định' : last.result === 'fail' ? 'Kiểm định KHÔNG ĐẠT' : left < 0 ? `Quá hạn kiểm định ${-left} ngày` : `Còn hạn kiểm định ${left} ngày`}</b>
          {bad ? 'CẤM VẬN HÀNH cho đến khi kiểm định đạt.' : `Hạn kế tiếp ${fmtDate(last!.nextDate)}`}
        </div>
      </div>
      <Section title="Thông tin">
        <dl className="kv">
          <dt>Nhóm</dt>
          <dd>{a.strictGroup || '—'}</dd>
          <dt>Số đăng ký</dt>
          <dd>{a.registrationNo || '—'}</dd>
        </dl>
      </Section>
      <Section title="Hồ sơ kiểm định" right={<button className="link" onClick={() => nav(`/safety/inspection/new?asset=${a.id}`)}>＋ Thêm</button>}>
        {ins.map((i) => (
          <Row
            key={i.id}
            title={`${fmtDate(i.date)} — ${i.result === 'pass' ? 'Đạt' : 'Không đạt'}`}
            sub={`Hạn ${fmtDate(i.nextDate)}${i.org ? ' · ' + i.org : ''}${i.certNo ? ' · Số ' + i.certNo : ''}`}
            left={<span className="status-dot" style={{ background: i.result === 'pass' ? 'var(--green)' : 'var(--red)' }} />}
            onClick={() => nav(`/safety/inspection/${i.id}`)}
          />
        ))}
        {!ins.length && <Empty>Chưa có</Empty>}
      </Section>
      <Section title="Người được giao vận hành" right={<button className="link" onClick={() => nav(`/assets/${a.id}/edit`)}>Sửa</button>}>
        {people.filter(Boolean).map((p) => {
          const d = daysFromToday(p!.certExpiry);
          return (
            <Row
              key={p!.id}
              title={p!.name}
              sub={p!.certExpiry ? `Chứng chỉ ${p!.certNo || ''} hạn ${fmtDate(p!.certExpiry)}` : 'Chưa nhập chứng chỉ'}
              value={p!.certExpiry ? <span style={{ color: d < 0 ? 'var(--red)' : d <= 30 ? 'var(--orange)' : 'var(--green)' }}>{d < 0 ? 'Hết hạn' : `${d} ngày`}</span> : undefined}
              onClick={() => nav('/people')}
            />
          );
        })}
        {!people.length && <Empty>Chưa giao người vận hành</Empty>}
      </Section>
    </>
  );
}

// ---------- Quality ----------
function QualityTab({ a }: { a: Asset }) {
  const s = useSettings();
  const hist = useLiveQuery(() => db.quality.where('assetId').equals(a.id!).reverse().sortBy('date'), [a.id]) || [];
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ to: a.qualityLevel || 2, date: today(), reason: '', docRef: '' });
  const cur = s.quality.find((q) => q.level === a.qualityLevel);
  return (
    <>
      <Section title="Cấp chất lượng hiện tại">
        <Row title={cur ? `${cur.name} – ${cur.desc}` : 'Chưa phân cấp'} left={<QualityBadge level={a.qualityLevel} />} chevron={false} />
      </Section>
      <button className="btn block" onClick={() => { setF({ to: a.qualityLevel || 2, date: today(), reason: '', docRef: '' }); setOpen(true); }}>
        Chuyển cấp chất lượng
      </button>
      <Section title="Lịch sử chuyển cấp">
        {hist.map((h) => (
          <Row
            key={h.id}
            title={
              <>
                {h.from ? <QualityBadge level={h.from} /> : null} {h.from ? '→' : ''} <QualityBadge level={h.to} />
              </>
            }
            sub={`${fmtDate(h.date)}${h.reason ? ' · ' + h.reason : ''}${h.docRef ? ' · ' + h.docRef : ''}`}
            chevron={false}
          />
        ))}
        {!hist.length && <Empty>Chưa có</Empty>}
      </Section>
      <Sheet open={open} onClose={() => setOpen(false)} title="Chuyển cấp chất lượng">
        <div className="group">
          <Field label="Cấp mới">
            <select value={f.to} onChange={(e) => setF({ ...f, to: Number(e.target.value) })}>
              {s.quality.map((q) => (
                <option key={q.level} value={q.level}>
                  {q.name} – {q.desc}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ngày">
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Lý do">
            <input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Sau sửa chữa lớn, kiểm tra định kỳ…" />
          </Field>
          <Field label="Số biên bản / quyết định">
            <input value={f.docRef} onChange={(e) => setF({ ...f, docRef: e.target.value })} />
          </Field>
        </div>
        <button
          className="btn block"
          style={{ marginTop: 14 }}
          onClick={async () => {
            await db.quality.add({ assetId: a.id!, date: f.date, from: a.qualityLevel, to: f.to, reason: f.reason, docRef: f.docRef });
            await db.assets.update(a.id!, { qualityLevel: f.to, updatedAt: now() });
            setOpen(false);
          }}
        >
          Lưu
        </button>
      </Sheet>
    </>
  );
}

// ===================== Workshop catalog =====================
export function WorkshopsPage() {
  const nav = useNavigate();
  const all = useLiveQuery(() => db.assets.toArray(), []) || [];
  const [edit, setEdit] = useState<Asset | null>(null);
  const [toast, setToast] = useToast();
  const stats = useMemo(() => {
    const byId = new Map(all.map((x) => [x.id!, x]));
    const root = (x: Asset) => {
      let cur: Asset | undefined = x;
      let g = 0;
      while (cur && cur.level !== 1 && g++ < 10) cur = cur.parentId != null ? byId.get(cur.parentId) : undefined;
      return cur?.level === 1 ? cur.id! : null;
    };
    const m = new Map<number, { lines: number; equip: number; broken: number; strict: number }>();
    for (const x of all) {
      if (x.level === 1) continue;
      const r = root(x);
      if (r == null) continue;
      const s = m.get(r) || { lines: 0, equip: 0, broken: 0, strict: 0 };
      if (x.level === 2) s.lines++;
      if (x.level === 3 && x.status !== 'retired') {
        s.equip++;
        if (x.status === 'broken' || x.status === 'stopped') s.broken++;
        if (x.strict) s.strict++;
      }
      m.set(r, s);
    }
    return m;
  }, [all]);
  const workshops = all.filter((x) => x.level === 1).sort((x, y) => x.code.localeCompare(y.code, 'vi', { numeric: true }));
  const blank = (): Asset => ({ level: 1, parentId: null, code: '', name: '', status: 'running', createdAt: now(), updatedAt: now() });
  const save = async () => {
    if (!edit) return;
    const code = edit.code.trim();
    if (!code || !edit.name.trim()) return setToast('Nhập mã và tên xưởng');
    const dup = await db.assets.where('code').equals(code).first();
    if (dup && dup.id !== edit.id) return setToast('Mã đã tồn tại');
    await db.assets.put({ ...edit, code, name: edit.name.trim(), updatedAt: now() });
    setEdit(null);
  };
  return (
    <Page title="Danh mục xưởng" back right={<button className="icon-btn" onClick={() => setEdit(blank())}>＋</button>}>
      {toast}
      <div className="group">
        {workshops.map((w) => {
          const s = stats.get(w.id!) || { lines: 0, equip: 0, broken: 0, strict: 0 };
          return (
            <Row
              key={w.id}
              left={<LevelIcon level={1} />}
              title={`${w.code} · ${w.name}`}
              sub={
                <>
                  {s.lines} dây chuyền · {s.equip} thiết bị
                  {s.broken ? <span className="danger"> · {s.broken} hỏng</span> : null}
                  {s.strict ? ` · ${s.strict} nghiêm ngặt` : ''}
                  {w.manager ? ` · ${w.manager}` : ''}
                </>
              }
              onClick={() => setEdit(w)}
            />
          );
        })}
        {!workshops.length && <Empty>Chưa có xưởng. Bấm ＋ để tạo xưởng đầu tiên.</Empty>}
      </div>
      <button className="btn block" style={{ marginTop: 14 }} onClick={() => setEdit(blank())}>
        ＋ Thêm xưởng
      </button>
      <div className="section-foot">Khi khai báo dây chuyền, thiết bị, anh chọn “Xưởng chủ quản” từ danh mục này.</div>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Sửa xưởng' : 'Thêm xưởng'}>
        {edit && (
          <>
            <div className="group">
              <div className="two">
                <Field label="Mã xưởng">
                  <input value={edit.code} autoCapitalize="characters" onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} placeholder="VD: X1" />
                </Field>
                <Field label="Trạng thái">
                  <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as AssetStatus })}>
                    <option value="running">Đang hoạt động</option>
                    <option value="stopped">Tạm ngừng</option>
                    <option value="retired">Giải thể</option>
                  </select>
                </Field>
              </div>
              <Field label="Tên xưởng">
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <div className="two">
                <Field label="Quản đốc / người phụ trách">
                  <input value={edit.manager || ''} onChange={(e) => setEdit({ ...edit, manager: e.target.value })} />
                </Field>
                <Field label="Điện thoại nội bộ">
                  <input value={edit.phone || ''} inputMode="tel" onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
                </Field>
              </div>
              <Field label="Vị trí">
                <input value={edit.location || ''} onChange={(e) => setEdit({ ...edit, location: e.target.value })} />
              </Field>
              <Field label="Ghi chú">
                <input value={edit.notes || ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
              </Field>
            </div>
            <div className="btn-row">
              {edit.id && (
                <button className="btn gray" onClick={() => nav(`/assets?parent=${edit.id}`)}>
                  Xem thiết bị
                </button>
              )}
              <button className="btn" onClick={save}>
                Lưu
              </button>
            </div>
            {edit.id && (
              <button
                className="btn block red"
                onClick={async () => {
                  const s = stats.get(edit.id!);
                  if (s && (s.lines || s.equip)) return alert(`Xưởng đang quản lý ${s.lines} dây chuyền, ${s.equip} thiết bị. Chuyển thiết bị sang xưởng khác hoặc chọn trạng thái “Giải thể” thay vì xóa.`);
                  if (!confirm('Xóa xưởng này?')) return;
                  await deleteAssetCascade(edit.id!);
                  setEdit(null);
                }}
              >
                Xóa xưởng
              </button>
            )}
          </>
        )}
      </Sheet>
    </Page>
  );
}

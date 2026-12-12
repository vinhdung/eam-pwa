import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db, now, today, PRIORITY_NAMES, WO_STATUS_NAMES,
  type PmPlan, type PmRecord, type WorkOrder, type WoStatus, type Priority
} from '../db';
import { Page, Section, Row, Field, Toggle, Badge, Empty, Segmented, SearchBox, useSettings, useToast } from '../components/ui';
import { AssetSelect, Files, ListEditor, PartUses } from '../components/widgets';
import { buildPathMap, fmtDate, fmtDateTime, fmtNum, fmtMoney, fromLocalInput, nextWoCode, partsCost, pmDue, syncPartsUsage, toLocalInput } from '../lib/util';
import { pmDueList } from '../lib/alerts';
import { dueText } from './Dashboard';

const PRIORITY_COLORS: Record<Priority, string> = { low: 'var(--muted)', normal: 'var(--accent)', high: 'var(--orange)', urgent: 'var(--red)' };
const WO_COLORS: Record<WoStatus, string> = { reported: 'var(--red)', inprogress: 'var(--orange)', waiting: 'var(--purple)', done: 'var(--green)' };

// ===================== Work list =====================
export function WorkPage() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'pm';
  return (
    <Page
      title="Công việc"
      large
      right={
        <button className="icon-btn" onClick={() => nav(tab === 'pm' ? '/pm/new' : '/wo/new')}>
          ＋
        </button>
      }
    >
      <Segmented
        value={tab}
        onChange={(v) => setSp({ tab: v }, { replace: true })}
        options={[
          { value: 'pm', label: 'Bảo trì định kỳ' },
          { value: 'wo', label: 'Sửa chữa, sự cố' }
        ]}
      />
      {tab === 'pm' ? <PmList /> : <WoList />}
    </Page>
  );
}

function PmList() {
  const nav = useNavigate();
  const [f, setF] = useState<'due' | 'all'>('due');
  const [q, setQ] = useState('');
  const list = useLiveQuery(() => pmDueList(), []) || [];
  const filtered = list
    .filter((d) => f === 'all' || d.state !== 'ok')
    .filter((d) => !q || [d.plan.title, d.asset?.code, d.asset?.name].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <SearchBox value={q} onChange={setQ} />
      <Segmented value={f} onChange={setF} options={[{ value: 'due', label: `Cần làm (${list.filter((d) => d.state !== 'ok').length})` }, { value: 'all', label: `Tất cả (${list.length})` }]} />
      <div className="group">
        {filtered.map((d) => (
          <Row
            key={d.plan.id}
            title={d.plan.title}
            sub={`${d.asset?.code} · ${d.asset?.name} — ${dueText(d.daysLeft, d.hoursLeft) || 'chưa đặt chu kỳ'}`}
            left={<span className="status-dot" style={{ background: d.state === 'overdue' ? 'var(--red)' : d.state === 'soon' ? 'var(--orange)' : 'var(--green)' }} />}
            onClick={() => nav(`/pm/${d.plan.id}`)}
          />
        ))}
        {!filtered.length && <Empty>{f === 'due' ? 'Không có việc PM quá hạn hoặc sắp đến hạn 👍' : 'Chưa có kế hoạch PM. Mở hồ sơ thiết bị › Bảo trì để thêm.'}</Empty>}
      </div>
    </>
  );
}

function WoList() {
  const nav = useNavigate();
  const [f, setF] = useState<'open' | 'done' | 'safety'>('open');
  const [q, setQ] = useState('');
  const wos = useLiveQuery(() => db.workOrders.reverse().sortBy('reportedAt'), []) || [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) || [];
  const { byId } = useMemo(() => buildPathMap(assets), [assets]);
  const list = wos
    .filter((w) => (f === 'open' ? w.status !== 'done' : f === 'done' ? w.status === 'done' : w.safety))
    .filter((w) => !q || [w.code, w.description, byId.get(w.assetId)?.name, byId.get(w.assetId)?.code, w.failureType].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <SearchBox value={q} onChange={setQ} />
      <Segmented
        value={f}
        onChange={setF}
        options={[
          { value: 'open', label: `Đang mở (${wos.filter((w) => w.status !== 'done').length})` },
          { value: 'done', label: 'Hoàn thành' },
          { value: 'safety', label: 'Sự cố an toàn' }
        ]}
      />
      <div className="group">
        {list.map((w) => {
          const a = byId.get(w.assetId);
          return (
            <Row
              key={w.id}
              left={<span className="status-dot" style={{ background: WO_COLORS[w.status] }} />}
              title={`${a?.name || '?'} — ${w.description}`}
              sub={
                <>
                  {w.code} · {fmtDateTime(w.reportedAt)} · {WO_STATUS_NAMES[w.status]}{' '}
                  {w.priority !== 'normal' && <Badge color={PRIORITY_COLORS[w.priority]}>{PRIORITY_NAMES[w.priority]}</Badge>} {w.safety && <Badge color="var(--red)">An toàn</Badge>}
                </>
              }
              onClick={() => nav(`/wo/${w.id}`)}
            />
          );
        })}
        {!list.length && <Empty>Không có phiếu</Empty>}
      </div>
      <button className="btn block red" style={{ marginTop: 14 }} onClick={() => nav('/wo/new')}>
        ⚠︎ Báo hỏng mới
      </button>
    </>
  );
}

// ===================== PM plan form =====================
export function PmPlanForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [toast, setToast] = useToast();
  const [p, setP] = useState<PmPlan | null>(null);
  useEffect(() => {
    (async () => {
      if (id) setP((await db.pmPlans.get(Number(id))) || null);
      else setP({ assetId: Number(sp.get('asset')) || 0, title: '', trigger: 'time', intervalDays: 30, checklist: [], active: true, lastDate: today() });
    })();
  }, [id]);
  if (!p) return <Page title="…" back children={null} />;
  const set = (x: Partial<PmPlan>) => setP({ ...p, ...x });
  const save = async () => {
    if (!p.assetId) return setToast('Chọn thiết bị');
    if (!p.title.trim()) return setToast('Nhập tên công việc');
    if ((p.trigger !== 'hours' && !p.intervalDays) || (p.trigger !== 'time' && !p.intervalHours)) return setToast('Nhập chu kỳ');
    const nid = await db.pmPlans.put(p);
    nav(`/pm/${nid}`, { replace: true });
  };
  return (
    <Page title={p.id ? 'Sửa kế hoạch PM' : 'Kế hoạch PM mới'} back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <Section>
        <Field label="Thiết bị / cụm">
          <AssetSelect value={p.assetId} onChange={(v) => set({ assetId: v || 0 })} levels={[2, 3, 4]} />
        </Field>
        <Field label="Tên công việc">
          <input value={p.title} onChange={(e) => set({ title: e.target.value })} placeholder="VD: Bảo dưỡng cấp 1 – thay dầu thủy lực" />
        </Field>
      </Section>
      <Section title="Chu kỳ">
        <Field label="Tính theo">
          <select value={p.trigger} onChange={(e) => set({ trigger: e.target.value as PmPlan['trigger'] })}>
            <option value="time">Theo lịch</option>
            <option value="hours">Theo giờ chạy</option>
            <option value="both">Kết hợp (cái nào đến trước)</option>
          </select>
        </Field>
        <div className="two">
          {p.trigger !== 'hours' && (
            <Field label="Chu kỳ (ngày)" hint="7 tuần · 30 tháng · 90 quý · 365 năm">
              <input type="number" inputMode="numeric" value={p.intervalDays ?? ''} onChange={(e) => set({ intervalDays: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          )}
          {p.trigger !== 'time' && (
            <Field label="Chu kỳ (giờ chạy)">
              <input type="number" inputMode="numeric" value={p.intervalHours ?? ''} onChange={(e) => set({ intervalHours: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          )}
        </div>
        <div className="two">
          {p.trigger !== 'hours' && (
            <Field label="Lần làm gần nhất">
              <input type="date" value={p.lastDate || ''} onChange={(e) => set({ lastDate: e.target.value })} />
            </Field>
          )}
          {p.trigger !== 'time' && (
            <Field label="Giờ chạy lần gần nhất">
              <input type="number" inputMode="decimal" value={p.lastHours ?? ''} onChange={(e) => set({ lastHours: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          )}
        </div>
        <Field label="Thời gian dự kiến (phút)">
          <input type="number" inputMode="numeric" value={p.estMinutes ?? ''} onChange={(e) => set({ estMinutes: e.target.value ? Number(e.target.value) : undefined })} />
        </Field>
        <Toggle label="Đang áp dụng" checked={p.active} onChange={(v) => set({ active: v })} />
      </Section>
      <Section title="Checklist công việc" footer="Mỗi lần thực hiện sẽ đánh dấu Đạt / Không đạt từng mục.">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={p.checklist} onChange={(v) => set({ checklist: v })} numbered placeholder="VD: Kiểm tra mức dầu thủy lực" />
        </div>
      </Section>
      <Section title="Ghi chú, yêu cầu an toàn">
        <Field label="Ghi chú">
          <textarea value={p.notes || ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Cắt điện, treo biển LOTO…" />
        </Field>
      </Section>
      <button className="btn block" onClick={save}>
        Lưu
      </button>
      {p.id && (
        <button
          className="btn block red"
          style={{ marginTop: 12 }}
          onClick={async () => {
            if (!confirm('Xóa kế hoạch và toàn bộ lịch sử thực hiện?')) return;
            await db.pmRecords.where('planId').equals(p.id!).delete();
            await db.pmPlans.delete(p.id!);
            nav(-2);
          }}
        >
          Xóa kế hoạch
        </button>
      )}
    </Page>
  );
}

// ===================== PM plan detail =====================
export function PmPlanDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const s = useSettings();
  const p = useLiveQuery(() => db.pmPlans.get(Number(id)), [id]);
  const a = useLiveQuery(() => (p ? db.assets.get(p.assetId) : undefined), [p?.assetId]);
  const recs = useLiveQuery(() => db.pmRecords.where('planId').equals(Number(id)).reverse().sortBy('date'), [id]) || [];
  if (!p) return <Page title="…" back children={null} />;
  const d = pmDue(p, a, s.dueSoonDays);
  return (
    <Page title="Kế hoạch PM" back right={<button className="link" onClick={() => nav(`/pm/${p.id}/edit`)}>Sửa</button>}>
      <h2 style={{ margin: '8px 0 2px' }}>{p.title}</h2>
      <div className="muted" onClick={() => a && nav(`/assets/${a.id}`)}>
        {a?.code} · {a?.name} ›
      </div>
      <div className={'alert' + (d.state === 'overdue' ? '' : d.state === 'soon' ? ' warn' : ' info')}>
        <span>{d.state === 'overdue' ? '⏰' : d.state === 'soon' ? '⚠︎' : '✅'}</span>
        <div>
          <b>{d.state === 'overdue' ? 'Quá hạn' : d.state === 'soon' ? 'Sắp đến hạn' : 'Trong hạn'}</b>
          {[d.dueDate && `Hạn ${fmtDate(d.dueDate)}`, d.dueHours != null && `tại ${fmtNum(d.dueHours)} giờ chạy (hiện ${fmtNum(a?.runHours)})`].filter(Boolean).join(' · ')}
          {' — '}
          {dueText(d.daysLeft, d.hoursLeft)}
        </div>
      </div>
      <button className="btn block green" onClick={() => nav(`/pm/${p.id}/do`)}>
        ▶︎ Thực hiện bảo trì
      </button>
      <Section title="Chu kỳ">
        <dl className="kv">
          <dt>Tính theo</dt>
          <dd>{p.trigger === 'time' ? 'Lịch' : p.trigger === 'hours' ? 'Giờ chạy' : 'Kết hợp'}</dd>
          {p.intervalDays && (<><dt>Mỗi</dt><dd>{p.intervalDays} ngày</dd></>)}
          {p.intervalHours && (<><dt>Mỗi</dt><dd>{p.intervalHours} giờ chạy</dd></>)}
          {p.estMinutes && (<><dt>Dự kiến</dt><dd>{p.estMinutes} phút</dd></>)}
          <dt>Trạng thái</dt>
          <dd>{p.active ? 'Đang áp dụng' : 'Tạm dừng'}</dd>
        </dl>
      </Section>
      {p.checklist.length > 0 && (
        <Section title="Checklist">
          {p.checklist.map((c, i) => (
            <Row key={i} title={`${i + 1}. ${c}`} chevron={false} />
          ))}
        </Section>
      )}
      {p.notes && (
        <Section title="Ghi chú">
          <div className="pre">{p.notes}</div>
        </Section>
      )}
      <Section title="Lịch sử thực hiện">
        {recs.map((r) => {
          const ng = r.results.filter((x) => !x.ok).length;
          return <Row key={r.id} title={fmtDate(r.date)} sub={`${r.performer || ''}${r.hours != null ? ` · ${fmtNum(r.hours)} h` : ''}${ng ? ` · ${ng} mục không đạt` : ' · Đạt'}`} onClick={() => nav(`/pm/record/${r.id}`)} />;
        })}
        {!recs.length && <Empty>Chưa thực hiện lần nào</Empty>}
      </Section>
    </Page>
  );
}

// ===================== PM execute / record =====================
export function PmExecute() {
  const { id, recordId } = useParams();
  const nav = useNavigate();
  const [toast, setToast] = useToast();
  const [r, setR] = useState<PmRecord | null>(null);
  const [plan, setPlan] = useState<PmPlan | null>(null);
  const [assetName, setAssetName] = useState('');
  useEffect(() => {
    (async () => {
      if (recordId) {
        const rec = await db.pmRecords.get(Number(recordId));
        if (!rec) return;
        setR(rec);
        setPlan((await db.pmPlans.get(rec.planId)) || null);
        const a = await db.assets.get(rec.assetId);
        setAssetName(`${a?.code} · ${a?.name}`);
      } else {
        const p = await db.pmPlans.get(Number(id));
        if (!p) return;
        const a = await db.assets.get(p.assetId);
        setPlan(p);
        setAssetName(`${a?.code} · ${a?.name}`);
        const bom = await db.bom.where('assetId').equals(p.assetId).toArray();
        setR({
          planId: p.id!,
          assetId: p.assetId,
          date: today(),
          hours: a?.runHours,
          results: p.checklist.map((item) => ({ item, ok: true })),
          parts: [],
          performer: '',
          durationMin: p.estMinutes
        });
        void bom;
      }
    })();
  }, [id, recordId]);
  if (!r || !plan) return <Page title="…" back children={null} />;
  const set = (x: Partial<PmRecord>) => setR({ ...r, ...x });
  const save = async () => {
    const recId = await db.pmRecords.put(r);
    // cập nhật kế hoạch: lần gần nhất
    const latest = (await db.pmRecords.where('planId').equals(plan.id!).toArray()).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    await db.pmPlans.update(plan.id!, { lastDate: latest.date, lastHours: latest.hours ?? plan.lastHours });
    if (r.hours != null) {
      const a = await db.assets.get(r.assetId);
      if (a && (a.runHours == null || r.hours > a.runHours)) await db.assets.update(a.id!, { runHours: r.hours, runHoursAt: r.date, updatedAt: now() });
    }
    await syncPartsUsage('pm', recId, r.assetId, r.parts, r.date);
    const ng = r.results.filter((x) => !x.ok);
    if (!r.id && ng.length && confirm(`${ng.length} mục không đạt. Tạo phiếu sửa chữa?`)) {
      nav(`/wo/new?asset=${r.assetId}&desc=${encodeURIComponent('PM không đạt: ' + ng.map((x) => x.item).join('; '))}`, { replace: true });
      return;
    }
    setToast('Đã lưu');
    nav(-1);
  };
  return (
    <Page title={r.id ? 'Phiếu PM' : 'Thực hiện PM'} back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <h3 style={{ margin: '6px 0 0' }}>{plan.title}</h3>
      <div className="muted">{assetName}</div>
      <Section>
        <div className="two">
          <Field label="Ngày thực hiện">
            <input type="date" value={r.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Giờ chạy tại thời điểm">
            <input type="number" inputMode="decimal" value={r.hours ?? ''} onChange={(e) => set({ hours: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
        <div className="two">
          <Field label="Người thực hiện">
            <input value={r.performer || ''} onChange={(e) => set({ performer: e.target.value })} />
          </Field>
          <Field label="Thời gian (phút)">
            <input type="number" inputMode="numeric" value={r.durationMin ?? ''} onChange={(e) => set({ durationMin: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
      </Section>
      {r.results.length > 0 && (
        <Section title={`Checklist (${r.results.filter((x) => x.ok).length}/${r.results.length} đạt)`}>
          {r.results.map((x, i) => (
            <div className="check-row" key={i}>
              <button className={'ck ' + (x.ok ? 'ok' : 'ng')} onClick={() => set({ results: r.results.map((y, j) => (j === i ? { ...y, ok: !y.ok } : y)) })}>
                {x.ok ? '✓' : '✕'}
              </button>
              <div className="grow">
                <div>{x.item}</div>
                <input placeholder="Ghi chú…" value={x.note || ''} onChange={(e) => set({ results: r.results.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)) })} />
              </div>
            </div>
          ))}
        </Section>
      )}
      <Section title="Vật tư, phụ tùng đã dùng" footer="Tự trừ tồn kho khi lưu.">
        <div style={{ padding: '4px 14px' }}>
          <PartUses value={r.parts} onChange={(v) => set({ parts: v })} assetId={r.assetId} />
        </div>
      </Section>
      <Section title="Ảnh">
        <Files ownerType="pm" ownerId={r.id || 0} ids={r.photoIds || []} onIds={(v) => set({ photoIds: v })} capture />
      </Section>
      <Section title="Nhận xét">
        <Field label="Ghi chú">
          <textarea value={r.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </Section>
      <button className="btn block green" onClick={save}>
        Hoàn thành & lưu
      </button>
      {r.id && (
        <button
          className="btn block red"
          style={{ marginTop: 12 }}
          onClick={async () => {
            if (!confirm('Xóa phiếu PM này? Phụ tùng đã xuất sẽ được hoàn lại kho.')) return;
            await syncPartsUsage('pm', r.id!, r.assetId, [], r.date);
            await db.pmRecords.delete(r.id!);
            nav(-1);
          }}
        >
          Xóa phiếu
        </button>
      )}
    </Page>
  );
}

// ===================== Work order =====================
export function WoForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const s = useSettings();
  const [toast, setToast] = useToast();
  const [w, setW] = useState<WorkOrder | null>(null);
  const [stopMachine, setStopMachine] = useState(true);
  const [cost, setCost] = useState(0);
  useEffect(() => {
    (async () => {
      if (id) setW((await db.workOrders.get(Number(id))) || null);
      else
        setW({
          code: await nextWoCode(),
          assetId: Number(sp.get('asset')) || 0,
          status: 'reported',
          priority: 'normal',
          failureType: s.failureTypes[0] || 'Khác',
          description: sp.get('desc') || '',
          reportedAt: now(),
          parts: [],
          causes: []
        });
    })();
  }, [id]);
  useEffect(() => {
    if (w) partsCost(w.parts).then(setCost);
  }, [JSON.stringify(w?.parts)]);
  if (!w) return <Page title="…" back children={null} />;
  const set = (x: Partial<WorkOrder>) => setW({ ...w, ...x });
  const setStatus = (st: WoStatus) => {
    const x: Partial<WorkOrder> = { status: st };
    if ((st === 'inprogress' || st === 'done') && !w.startedAt) x.startedAt = now();
    if (st === 'done' && !w.finishedAt) x.finishedAt = now();
    if (st !== 'done') x.finishedAt = undefined;
    set(x);
  };
  const autoDowntime = w.finishedAt ? Math.round((+new Date(w.finishedAt) - +new Date(w.reportedAt)) / 60000) : undefined;
  const autoRepair = w.finishedAt && w.startedAt ? Math.round((+new Date(w.finishedAt) - +new Date(w.startedAt)) / 60000) : undefined;
  const save = async () => {
    if (!w.assetId) return setToast('Chọn thiết bị');
    if (!w.description.trim()) return setToast('Mô tả hiện tượng hỏng');
    const isNew = !w.id;
    const rec: WorkOrder = { ...w };
    if (rec.status === 'done') {
      if (rec.downtimeMin == null && autoDowntime != null) rec.downtimeMin = autoDowntime;
      if (rec.repairMin == null && autoRepair != null) rec.repairMin = autoRepair;
    }
    const wid = await db.workOrders.put(rec);
    await syncPartsUsage('wo', wid, rec.assetId, rec.parts, (rec.finishedAt || rec.reportedAt).slice(0, 10));
    const a = await db.assets.get(rec.assetId);
    if (a) {
      if (isNew && stopMachine && a.status !== 'broken') await db.assets.update(a.id!, { status: 'broken', updatedAt: now() });
      if (rec.status === 'done' && a.status === 'broken') {
        const open = await db.workOrders.where('assetId').equals(a.id!).filter((x) => x.status !== 'done').count();
        if (!open && confirm('Chuyển trạng thái thiết bị về "Đang chạy"?')) await db.assets.update(a.id!, { status: 'running', updatedAt: now() });
      }
    }
    if (isNew) nav(`/wo/${wid}`, { replace: true });
    else {
      setToast('Đã lưu');
      nav(-1);
    }
  };
  return (
    <Page title={w.id ? w.code : 'Báo hỏng'} back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <Segmented value={w.status} onChange={setStatus} options={(Object.keys(WO_STATUS_NAMES) as WoStatus[]).map((k) => ({ value: k, label: WO_STATUS_NAMES[k] }))} />
      <Section title="Sự cố">
        <Field label="Thiết bị / cụm">
          <AssetSelect value={w.assetId} onChange={(v) => set({ assetId: v || 0 })} levels={[2, 3, 4]} />
        </Field>
        <Field label="Hiện tượng hỏng">
          <textarea value={w.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="two">
          <Field label="Loại hỏng">
            <select value={w.failureType} onChange={(e) => set({ failureType: e.target.value })}>
              {s.failureTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Ưu tiên">
            <select value={w.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
              {Object.entries(PRIORITY_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Thời điểm báo hỏng">
          <input type="datetime-local" value={toLocalInput(w.reportedAt)} onChange={(e) => set({ reportedAt: fromLocalInput(e.target.value) || w.reportedAt })} />
        </Field>
        {!w.id && <Toggle label="Máy phải dừng (chuyển trạng thái Hỏng)" checked={stopMachine} onChange={setStopMachine} />}
      </Section>

      <Section title="An toàn">
        <Toggle label="Sự cố liên quan an toàn lao động" checked={!!w.safety} onChange={(v) => set({ safety: v })} />
        {w.safety && (
          <Field label="Mô tả mức độ, người bị ảnh hưởng, biện pháp tức thời">
            <textarea value={w.safetyNote || ''} onChange={(e) => set({ safetyNote: e.target.value })} />
          </Field>
        )}
      </Section>

      <Section title="Ảnh trước khi sửa">
        <Files ownerType="wo" ownerId={w.id || 0} ids={w.photoBefore || []} onIds={(v) => set({ photoBefore: v })} capture />
      </Section>

      <Section title="Sửa chữa">
        <div className="two">
          <Field label="Bắt đầu sửa">
            <input type="datetime-local" value={toLocalInput(w.startedAt)} onChange={(e) => set({ startedAt: fromLocalInput(e.target.value) })} />
          </Field>
          <Field label="Hoàn thành">
            <input type="datetime-local" value={toLocalInput(w.finishedAt)} onChange={(e) => set({ finishedAt: fromLocalInput(e.target.value) })} />
          </Field>
        </div>
        <div className="two">
          <Field label="Dừng máy (phút)" hint={autoDowntime != null ? `Tự tính: ${autoDowntime} phút` : 'Để trống để tự tính'}>
            <input type="number" inputMode="numeric" value={w.downtimeMin ?? ''} onChange={(e) => set({ downtimeMin: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
          <Field label="Thời gian sửa (phút)" hint={autoRepair != null ? `Tự tính: ${autoRepair} phút` : undefined}>
            <input type="number" inputMode="numeric" value={w.repairMin ?? ''} onChange={(e) => set({ repairMin: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
        <Field label="Người thực hiện">
          <input value={w.performer || ''} onChange={(e) => set({ performer: e.target.value })} />
        </Field>
        <Field label="Biện pháp khắc phục">
          <textarea value={w.fix || ''} onChange={(e) => set({ fix: e.target.value })} />
        </Field>
      </Section>

      <Section title="Vật tư, phụ tùng đã dùng" footer={`Chi phí phụ tùng: ${fmtMoney(cost)}. Tự trừ tồn kho khi lưu.`}>
        <div style={{ padding: '4px 14px' }}>
          <PartUses value={w.parts} onChange={(v) => set({ parts: v })} assetId={w.assetId} />
        </div>
        <Field label="Chi phí khác / nhân công (đ)">
          <input type="number" inputMode="numeric" value={w.laborCost ?? ''} onChange={(e) => set({ laborCost: e.target.value ? Number(e.target.value) : undefined })} />
        </Field>
      </Section>

      <Section title="Phân tích nguyên nhân gốc (5 Why)" footer="Hỏi “Tại sao?” liên tiếp cho đến khi tìm ra nguyên nhân gốc.">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={w.causes || []} onChange={(v) => set({ causes: v.slice(0, 7) })} numbered placeholder="Tại sao…?" />
        </div>
        <Field label="Nguyên nhân gốc">
          <textarea value={w.rootCause || ''} onChange={(e) => set({ rootCause: e.target.value })} />
        </Field>
        <Field label="Biện pháp phòng ngừa tái diễn">
          <textarea value={w.prevention || ''} onChange={(e) => set({ prevention: e.target.value })} />
        </Field>
      </Section>

      <Section title="Ảnh sau khi sửa">
        <Files ownerType="wo" ownerId={w.id || 0} ids={w.photoAfter || []} onIds={(v) => set({ photoAfter: v })} capture />
      </Section>

      <button className="btn block" onClick={save}>
        Lưu phiếu
      </button>
      {w.id && w.prevention && (
        <button className="btn block gray" style={{ marginTop: 12 }} onClick={() => nav(`/pm/new?asset=${w.assetId}`)}>
          ＋ Tạo kế hoạch PM phòng ngừa
        </button>
      )}
      {w.id && (
        <button
          className="btn block red"
          style={{ marginTop: 12 }}
          onClick={async () => {
            if (!confirm('Xóa phiếu? Phụ tùng đã xuất sẽ được hoàn lại kho.')) return;
            await syncPartsUsage('wo', w.id!, w.assetId, [], w.reportedAt);
            await db.workOrders.delete(w.id!);
            nav(-1);
          }}
        >
          Xóa phiếu
        </button>
      )}
    </Page>
  );
}

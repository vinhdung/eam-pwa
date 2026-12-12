import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, today, type OeeRecord } from '../db';
import { Page, Section, Row, Field, Empty, Segmented, Sheet, Stat, Bars, useSettings } from '../components/ui';
import { AssetSelect } from '../components/widgets';
import { addDays, buildPathMap, fmtDate, fmtMoney, fmtNum } from '../lib/util';
import { calcKpi, calcOee, maintenanceCost, woDowntimeMin } from '../lib/kpi';
import { pmDueList } from '../lib/alerts';
import { exportRows, importOee, readTable } from '../lib/excel';

export function MorePage() {
  const nav = useNavigate();
  return (
    <Page title="Thêm" large>
      <Section title="Danh mục">
        <Row left={<span>🏭</span>} title="Danh mục xưởng" onClick={() => nav('/workshops')} />
      </Section>
      <Section title="Phân tích">
        <Row left={<span>🧭</span>} title="Cơ cấu thiết bị: xuất xứ, chủng loại, tuổi" onClick={() => nav('/stats')} />
        <Row left={<span>📊</span>} title="KPI: MTBF, MTTR, Availability, chi phí" onClick={() => nav('/kpi')} />
        <Row left={<span>⏱</span>} title="OEE dây chuyền" onClick={() => nav('/oee')} />
      </Section>
      <Section title="An toàn lao động">
        <Row left={<span>🦺</span>} title="Sổ theo dõi thiết bị nghiêm ngặt ATLĐ" onClick={() => nav('/safety')} />
        <Row left={<span>👷</span>} title="Nhân sự và chứng chỉ ATLĐ" onClick={() => nav('/people')} />
      </Section>
      <Section title="Công cụ">
        <Row left={<span>🏷</span>} title="In tem QR thiết bị" onClick={() => nav('/labels')} />
        <Row left={<span>💾</span>} title="Dữ liệu: sao lưu, khôi phục, Excel" onClick={() => nav('/data')} />
        <Row left={<span>⚙︎</span>} title="Cài đặt" onClick={() => nav('/settings')} />
      </Section>
      <div className="section-foot" style={{ textAlign: 'center' }}>
        Dữ liệu chỉ lưu trên thiết bị này · Phiên bản {__APP_VERSION__}
      </div>
    </Page>
  );
}

// ===================== KPI =====================
export function KpiPage() {
  const nav = useNavigate();
  const s = useSettings();
  const [days, setDays] = useState('90');
  const [scope, setScope] = useState<number | null>(null);
  const data = useLiveQuery(async () => {
    const [assets, wos, tx, parts, dues] = await Promise.all([db.assets.toArray(), db.workOrders.toArray(), db.stockTx.toArray(), db.parts.toArray(), pmDueList()]);
    return { assets, wos, tx, parts, dues };
  }, []);
  const to = today();
  const from = addDays(to, -Number(days) + 1);
  const r = useMemo(() => {
    if (!data) return null;
    const { pathOf } = buildPathMap(data.assets);
    // phạm vi
    const inScope = new Set<number>();
    if (scope == null) data.assets.forEach((a) => inScope.add(a.id!));
    else {
      inScope.add(scope);
      let grew = true;
      while (grew) {
        grew = false;
        for (const a of data.assets) if (a.parentId != null && inScope.has(a.parentId) && !inScope.has(a.id!)) { inScope.add(a.id!); grew = true; }
      }
    }
    const equip = data.assets.filter((a) => a.level === 3 && inScope.has(a.id!) && a.status !== 'retired');
    // gom sự cố của cụm về thiết bị cha
    const toEquip = (id: number): number => {
      const a = data.assets.find((x) => x.id === id);
      if (!a) return id;
      if (a.level === 4 && a.parentId != null) return a.parentId;
      return id;
    };
    const wos = data.wos.filter((w) => inScope.has(w.assetId) && w.reportedAt.slice(0, 10) >= from && w.reportedAt.slice(0, 10) <= to);
    const mapped = wos.map((w) => ({ ...w, assetId: toEquip(w.assetId) }));
    const rows = equip.map((a) => ({ a, k: calcKpi(a, mapped, from, to, s.hoursPerDay), path: pathOf(a.parentId) }));
    const failures = wos.length;
    const downtimeH = wos.reduce((x, w) => x + woDowntimeMin(w), 0) / 60;
    const periodH = rows.reduce((x, r) => x + r.k.periodH, 0);
    const repairH = rows.reduce((x, r) => x + r.k.repairH, 0);
    const uptime = periodH - rows.reduce((x, r) => x + r.k.downtimeH, 0);
    const dues = data.dues.filter((d) => inScope.has(d.plan.assetId));
    const compliance = dues.length ? dues.filter((d) => d.state !== 'overdue').length / dues.length : 1;
    const cost = maintenanceCost(wos, data.tx.filter((t) => t.assetId == null || inScope.has(t.assetId)), data.parts, from, to);
    const byType = new Map<string, { n: number; h: number }>();
    for (const w of wos) {
      const t = byType.get(w.failureType) || { n: 0, h: 0 };
      t.n++;
      t.h += woDowntimeMin(w) / 60;
      byType.set(w.failureType, t);
    }
    return {
      rows,
      failures,
      downtimeH,
      mtbf: failures ? uptime / failures : Infinity,
      mttr: failures ? repairH / failures : 0,
      availability: periodH ? uptime / periodH : 1,
      compliance,
      cost,
      safety: wos.filter((w) => w.safety).length,
      pareto: [...byType.entries()].map(([k, v]) => ({ label: k, ...v })).sort((a, b) => b.n - a.n),
      topDown: rows.filter((x) => x.k.downtimeH > 0).sort((a, b) => b.k.downtimeH - a.k.downtimeH).slice(0, 10)
    };
  }, [data, days, scope, s.hoursPerDay]);
  if (!r) return <Page title="KPI" back children={null} />;
  const exportKpi = () =>
    exportRows(
      'kpi-thiet-bi',
      'KPI',
      r.rows.map((x) => ({
        'Mã': x.a.code,
        'Tên': x.a.name,
        'Thuộc': x.path,
        'Số lần hỏng': x.k.failures,
        'Dừng máy (giờ)': Number(x.k.downtimeH.toFixed(2)),
        'MTBF (giờ)': x.k.mtbf === Infinity ? '' : Number(x.k.mtbf.toFixed(1)),
        'MTTR (giờ)': Number(x.k.mttr.toFixed(2)),
        'Availability (%)': Number((x.k.availability * 100).toFixed(2)),
        'Từ ngày': from,
        'Đến ngày': to
      }))
    );
  return (
    <Page title="KPI bảo trì" back right={<button className="link" onClick={exportKpi}>Xuất</button>}>
      <Segmented value={days} onChange={setDays} options={[{ value: '30', label: '30 ngày' }, { value: '90', label: '90 ngày' }, { value: '180', label: '6 tháng' }, { value: '365', label: '12 tháng' }]} />
      <div className="group" style={{ marginBottom: 12 }}>
        <Field label="Phạm vi">
          <AssetSelect value={scope} onChange={setScope} levels={[1, 2]} placeholder="Toàn nhà máy" />
        </Field>
      </div>
      <div className="stats">
        <Stat label="Availability" value={`${fmtNum(r.availability * 100, 1)}%`} color="var(--green)" />
        <Stat label="MTBF (giờ)" value={r.mtbf === Infinity ? '–' : fmtNum(r.mtbf)} />
        <Stat label="MTTR (giờ)" value={fmtNum(r.mttr, 1)} color="var(--orange)" />
        <Stat label="Tuân thủ PM" value={`${fmtNum(r.compliance * 100, 0)}%`} color={r.compliance >= 0.9 ? 'var(--green)' : 'var(--red)'} sub="kế hoạch không quá hạn" />
        <Stat label="Số lần hỏng" value={r.failures} color="var(--red)" />
        <Stat label="Giờ dừng máy" value={fmtNum(r.downtimeH, 1)} color="var(--red)" />
        <Stat label="Chi phí bảo trì" value={fmtNum(r.cost.total / 1e6, 1)} sub={`triệu đ (PT ${fmtMoney(r.cost.partsCost)})`} color="var(--purple)" />
        <Stat label="Sự cố an toàn" value={r.safety} color="var(--red)" />
      </div>
      <Section title="Pareto theo loại hỏng (số lần)">
        <Bars data={r.pareto.map((x) => ({ label: x.label, value: x.n }))} color="var(--red)" />
      </Section>
      <Section title="Pareto theo loại hỏng (giờ dừng)">
        <Bars data={[...r.pareto].sort((a, b) => b.h - a.h).map((x) => ({ label: x.label, value: Number(x.h.toFixed(1)) }))} unit=" h" color="var(--orange)" />
      </Section>
      <Section title="Top 10 thiết bị dừng máy nhiều nhất">
        <Bars data={r.topDown.map((x) => ({ label: x.a.code, value: Number(x.k.downtimeH.toFixed(1)) }))} unit=" h" color="var(--orange)" />
      </Section>
      <Section title="Chi tiết theo thiết bị" footer="MTBF = thời gian chạy / số lần hỏng; thời gian kế hoạch = số ngày × giờ VH/ngày của từng thiết bị. Sự cố của cụm tính cho thiết bị cha.">
        {r.rows
          .filter((x) => x.k.failures > 0)
          .sort((a, b) => a.k.availability - b.k.availability)
          .map((x) => (
            <Row
              key={x.a.id}
              title={`${x.a.code} · ${x.a.name}`}
              sub={`${x.k.failures} lần · MTBF ${x.k.mtbf === Infinity ? '–' : fmtNum(x.k.mtbf)} h · MTTR ${fmtNum(x.k.mttr, 1)} h`}
              value={<b style={{ color: x.k.availability < 0.9 ? 'var(--red)' : x.k.availability < 0.97 ? 'var(--orange)' : 'var(--green)' }}>{fmtNum(x.k.availability * 100, 1)}%</b>}
              onClick={() => nav(`/assets/${x.a.id}`)}
            />
          ))}
        {!r.rows.some((x) => x.k.failures > 0) && <Empty>Không có sự cố trong kỳ</Empty>}
      </Section>
    </Page>
  );
}

// ===================== OEE =====================
export function OeePage() {
  const nav = useNavigate();
  const lines = useLiveQuery(() => db.assets.filter((a) => !!a.oeeEnabled).toArray(), []) || [];
  const [lineId, setLineId] = useState<number | null>(null);
  const [days, setDays] = useState('30');
  const [edit, setEdit] = useState<OeeRecord | null>(null);
  const [msg, setMsg] = useState('');
  const sel = lineId ?? lines[0]?.id ?? null;
  const line = lines.find((l) => l.id === sel);
  const from = addDays(today(), -Number(days) + 1);
  const recs = useLiveQuery(() => (sel ? db.oee.where('lineId').equals(sel).toArray() : Promise.resolve([] as OeeRecord[])), [sel]) || [];
  const inRange = recs.filter((r) => r.date >= from).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.shift < b.shift ? 1 : -1));
  const o = calcOee(inRange);
  const color = (v: number, good: number) => (v >= good ? 'var(--green)' : v >= good - 0.15 ? 'var(--orange)' : 'var(--red)');
  return (
    <Page title="OEE" back right={sel ? <button className="icon-btn" onClick={() => setEdit({ lineId: sel, date: today(), shift: '1', plannedMin: 480, downtimeMin: 0, idealCycleSec: line?.idealCycleSec || 0, total: 0, good: 0 })}>＋</button> : undefined}>
      {!lines.length ? (
        <Empty>
          Chưa có dây chuyền nào bật theo dõi OEE. Mở hồ sơ dây chuyền › Sửa › bật “Theo dõi OEE”.
          <br />
          <button className="btn small" onClick={() => nav('/assets')}>Đến danh sách thiết bị</button>
        </Empty>
      ) : (
        <>
          <div className="group">
            <Field label="Dây chuyền / thiết bị">
              <select value={sel ?? ''} onChange={(e) => setLineId(Number(e.target.value))}>
                {lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Segmented value={days} onChange={setDays} options={[{ value: '7', label: '7 ngày' }, { value: '30', label: '30 ngày' }, { value: '90', label: '90 ngày' }]} />
          <div className="stats">
            <Stat label="OEE" value={`${fmtNum(o.oee * 100, 1)}%`} color={color(o.oee, 0.85)} sub="Chuẩn thế giới ≥ 85%" />
            <Stat label="Availability" value={`${fmtNum(o.a * 100, 1)}%`} color={color(o.a, 0.9)} />
            <Stat label="Performance" value={`${fmtNum(o.p * 100, 1)}%`} color={color(o.p, 0.95)} />
            <Stat label="Quality" value={`${fmtNum(o.q * 100, 1)}%`} color={color(o.q, 0.99)} />
          </div>
          <Section title="Tổng hợp">
            <dl className="kv">
              <dt>Thời gian kế hoạch</dt>
              <dd>{fmtNum(o.plannedMin / 60, 1)} giờ</dd>
              <dt>Thời gian dừng</dt>
              <dd>{fmtNum(o.downtimeMin / 60, 1)} giờ</dd>
              <dt>Tổng sản phẩm</dt>
              <dd>{fmtNum(o.total)}</dd>
              <dt>Sản phẩm đạt</dt>
              <dd>{fmtNum(o.good)}</dd>
              <dt>Phế phẩm</dt>
              <dd>{fmtNum(o.total - o.good)}</dd>
            </dl>
          </Section>
          <Section title="OEE theo ca">
            <Bars data={inRange.slice(0, 20).map((r) => ({ label: `${fmtDate(r.date)} ca ${r.shift}`, value: Number((calcOee([r]).oee * 100).toFixed(1)) }))} unit="%" />
          </Section>
          <Section title="Dữ liệu ca">
            {inRange.map((r) => {
              const x = calcOee([r]);
              return <Row key={r.id} title={`${fmtDate(r.date)} · Ca ${r.shift}`} sub={`A ${fmtNum(x.a * 100, 0)}% · P ${fmtNum(x.p * 100, 0)}% · Q ${fmtNum(x.q * 100, 0)}% · ${r.total} SP`} value={`${fmtNum(x.oee * 100, 1)}%`} onClick={() => setEdit(r)} />;
            })}
            {!inRange.length && <Empty>Chưa có dữ liệu. Bấm ＋ để nhập ca, hoặc nhập CSV/Excel bên dưới.</Empty>}
          </Section>
        </>
      )}
      <label className="btn block gray" style={{ marginTop: 8 }}>
        Nhập OEE từ CSV / Excel
        <input
          type="file"
          hidden
          accept=".csv,.xlsx"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const res = await importOee(await readTable(f));
              setMsg(`Đã nhập ${res.added} ca.${res.errors.length ? ` ${res.errors.length} lỗi: ${res.errors.slice(0, 3).join('; ')}` : ''}`);
            } catch (err: any) {
              setMsg('Không đọc được tệp: ' + err.message);
            }
          }}
        />
      </label>
      {msg && <div className="section-foot">{msg}</div>}
      <div className="section-foot">Cột mẫu: {['Mã dây chuyền', 'Ngày', 'Ca', 'Thời gian kế hoạch (phút)', 'Thời gian dừng (phút)', 'Cycle time chuẩn (giây)', 'Tổng sản phẩm', 'Sản phẩm đạt'].join(' · ')}. Tải tệp mẫu ở Thêm › Dữ liệu.</div>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Dữ liệu ca">
        {edit && (
          <>
            <div className="group">
              <div className="two">
                <Field label="Ngày">
                  <input type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} />
                </Field>
                <Field label="Ca">
                  <input value={edit.shift} onChange={(e) => setEdit({ ...edit, shift: e.target.value })} />
                </Field>
              </div>
              <div className="two">
                <Field label="Thời gian kế hoạch (phút)">
                  <input type="number" inputMode="numeric" value={edit.plannedMin} onChange={(e) => setEdit({ ...edit, plannedMin: Number(e.target.value) })} />
                </Field>
                <Field label="Thời gian dừng (phút)">
                  <input type="number" inputMode="numeric" value={edit.downtimeMin} onChange={(e) => setEdit({ ...edit, downtimeMin: Number(e.target.value) })} />
                </Field>
              </div>
              <Field label="Cycle time chuẩn (giây/SP)">
                <input type="number" inputMode="decimal" value={edit.idealCycleSec} onChange={(e) => setEdit({ ...edit, idealCycleSec: Number(e.target.value) })} />
              </Field>
              <div className="two">
                <Field label="Tổng sản phẩm">
                  <input type="number" inputMode="numeric" value={edit.total} onChange={(e) => setEdit({ ...edit, total: Number(e.target.value) })} />
                </Field>
                <Field label="Sản phẩm đạt">
                  <input type="number" inputMode="numeric" value={edit.good} onChange={(e) => setEdit({ ...edit, good: Number(e.target.value) })} />
                </Field>
              </div>
              <Field label="Ghi chú">
                <input value={edit.notes || ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
              </Field>
            </div>
            <div className="section-foot">OEE ca này: {fmtNum(calcOee([edit]).oee * 100, 1)}%</div>
            <div className="btn-row">
              {edit.id && (
                <button className="btn red" onClick={async () => { await db.oee.delete(edit.id!); setEdit(null); }}>
                  Xóa
                </button>
              )}
              <button
                className="btn"
                onClick={async () => {
                  if (edit.good > edit.total) return alert('Sản phẩm đạt không thể lớn hơn tổng');
                  await db.oee.put(edit);
                  setEdit(null);
                }}
              >
                Lưu
              </button>
            </div>
          </>
        )}
      </Sheet>
    </Page>
  );
}

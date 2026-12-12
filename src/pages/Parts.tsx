import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, today, type Part } from '../db';
import { Page, Section, Row, Field, Toggle, Badge, Empty, Segmented, Sheet, SearchBox, useToast } from '../components/ui';
import { fmtDate, fmtMoney, fmtNum } from '../lib/util';
import { purchaseSuggestions } from '../lib/alerts';
import { exportRows } from '../lib/excel';

export function PartsPage() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const f = sp.get('f') || 'all';
  const [q, setQ] = useState('');
  const parts = useLiveQuery(() => db.parts.toArray(), []) || [];
  const sugg = useLiveQuery(() => (f === 'buy' ? purchaseSuggestions(90) : Promise.resolve([])), [f]) || [];
  const list = parts
    .filter((p) => f === 'all' || (f === 'low' && p.stock < p.minStock) || (f === 'critical' && p.critical))
    .filter((p) => !q || [p.code, p.name, p.spec, p.manufacturer, p.supplier].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  const value = parts.reduce((s, p) => s + p.stock * (p.unitPrice || 0), 0);
  return (
    <Page title="Kho phụ tùng" large right={<button className="icon-btn" onClick={() => nav('/parts/new')}>＋</button>}>
      <SearchBox value={q} onChange={setQ} placeholder="Mã, tên, thông số, hãng…" />
      <Segmented
        value={f}
        onChange={(v) => setSp({ f: v }, { replace: true })}
        options={[
          { value: 'all', label: 'Tất cả' },
          { value: 'low', label: `Dưới mức (${parts.filter((p) => p.stock < p.minStock).length})` },
          { value: 'critical', label: 'Chiến lược' },
          { value: 'buy', label: 'Dự trù mua' }
        ]}
      />
      {f === 'buy' ? (
        <>
          <Section title="Gợi ý dự trù 90 ngày tới" footer="= nhu cầu theo kế hoạch PM (BOM × số lần PM) + mức tối thiểu − tồn kho. Phụ tùng chiến lược xếp trước; lưu ý thời gian mua.">
            {sugg.map((x) => (
              <Row
                key={x.part.id}
                title={
                  <>
                    {x.part.code} · {x.part.name} {x.part.critical && <Badge color="var(--red)">Chiến lược</Badge>}
                  </>
                }
                sub={`Tồn ${x.part.stock} · Tối thiểu ${x.part.minStock} · Nhu cầu PM ${x.need}${x.part.leadTimeDays ? ` · Mua mất ${x.part.leadTimeDays} ngày` : ''}${x.part.supplier ? ` · ${x.part.supplier}` : ''}`}
                value={<b style={{ color: 'var(--accent)' }}>{x.suggest} {x.part.unit}</b>}
                onClick={() => nav(`/parts/${x.part.id}`)}
              />
            ))}
            {!sugg.length && <Empty>Không cần mua thêm</Empty>}
          </Section>
          {sugg.length > 0 && (
            <button
              className="btn block"
              onClick={() =>
                exportRows(
                  'du-tru-phu-tung',
                  'Dự trù',
                  sugg.map((x) => ({
                    'Mã': x.part.code,
                    'Tên': x.part.name,
                    'Thông số': x.part.spec || '',
                    'ĐVT': x.part.unit,
                    'Tồn': x.part.stock,
                    'Tối thiểu': x.part.minStock,
                    'Nhu cầu PM 90 ngày': x.need,
                    'Đề nghị mua': x.suggest,
                    'Đơn giá': x.part.unitPrice || 0,
                    'Thành tiền': (x.part.unitPrice || 0) * x.suggest,
                    'Chiến lược': x.part.critical ? 'Có' : '',
                    'Thời gian mua (ngày)': x.part.leadTimeDays || '',
                    'Nhà cung cấp': x.part.supplier || ''
                  }))
                )
              }
            >
              Xuất bảng dự trù Excel
            </button>
          )}
        </>
      ) : (
        <>
          <div className="group">
            {list.map((p) => (
              <Row
                key={p.id}
                title={
                  <>
                    {p.name} {p.critical && <Badge color="var(--red)">Chiến lược</Badge>}
                  </>
                }
                sub={`${p.code}${p.spec ? ' · ' + p.spec : ''}${p.location ? ' · ' + p.location : ''}`}
                value={
                  <span style={{ color: p.stock < p.minStock ? 'var(--red)' : undefined, fontWeight: 600 }}>
                    {fmtNum(p.stock, 2)} {p.unit}
                  </span>
                }
                onClick={() => nav(`/parts/${p.id}`)}
              />
            ))}
            {!list.length && <Empty>{parts.length ? 'Không có kết quả' : 'Kho trống. Bấm ＋ để thêm, hoặc nhập từ Excel ở Thêm › Dữ liệu.'}</Empty>}
          </div>
          {parts.length > 0 && <div className="section-foot">{parts.length} mã · Giá trị tồn kho {fmtMoney(value)}</div>}
        </>
      )}
    </Page>
  );
}

export function PartForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const [toast, setToast] = useToast();
  const [p, setP] = useState<Part | null>(null);
  useEffect(() => {
    (async () => {
      if (id) setP((await db.parts.get(Number(id))) || null);
      else setP({ code: '', name: '', unit: 'cái', stock: 0, minStock: 0 });
    })();
  }, [id]);
  if (!p) return <Page title="…" back children={null} />;
  const set = (x: Partial<Part>) => setP({ ...p, ...x });
  const save = async () => {
    if (!p.code.trim() || !p.name.trim()) return setToast('Nhập mã và tên');
    const dup = await db.parts.where('code').equals(p.code.trim()).first();
    if (dup && dup.id !== p.id) return setToast('Mã đã tồn tại');
    const isNew = !p.id;
    const pid = await db.parts.put({ ...p, code: p.code.trim() });
    if (isNew && p.stock) await db.stockTx.add({ partId: pid, type: 'adjust', qty: p.stock, date: today(), refType: 'manual', note: 'Tồn đầu kỳ' });
    nav(isNew ? `/parts/${pid}` : -1 as any, { replace: isNew });
  };
  return (
    <Page title={p.id ? 'Sửa phụ tùng' : 'Phụ tùng mới'} back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <Section>
        <div className="two">
          <Field label="Mã">
            <input value={p.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} autoCapitalize="characters" />
          </Field>
          <Field label="ĐVT">
            <input value={p.unit} onChange={(e) => set({ unit: e.target.value })} />
          </Field>
        </div>
        <Field label="Tên">
          <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Thông số / part number">
          <input value={p.spec || ''} onChange={(e) => set({ spec: e.target.value })} />
        </Field>
        <div className="two">
          <Field label="Hãng">
            <input value={p.manufacturer || ''} onChange={(e) => set({ manufacturer: e.target.value })} />
          </Field>
          <Field label="Nhà cung cấp">
            <input value={p.supplier || ''} onChange={(e) => set({ supplier: e.target.value })} />
          </Field>
        </div>
      </Section>
      <Section title="Tồn kho">
        <div className="two">
          {!p.id && (
            <Field label="Tồn đầu kỳ">
              <input type="number" inputMode="decimal" value={p.stock} onChange={(e) => set({ stock: Number(e.target.value) })} />
            </Field>
          )}
          <Field label="Mức tối thiểu">
            <input type="number" inputMode="decimal" value={p.minStock} onChange={(e) => set({ minStock: Number(e.target.value) })} />
          </Field>
          <Field label="Đơn giá (đ)">
            <input type="number" inputMode="numeric" value={p.unitPrice ?? ''} onChange={(e) => set({ unitPrice: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
        <Field label="Vị trí kho">
          <input value={p.location || ''} onChange={(e) => set({ location: e.target.value })} />
        </Field>
      </Section>
      <Section title="Phụ tùng chiến lược" footer="Phụ tùng quan trọng, thiếu là dừng dây chuyền lâu, hoặc mua mất nhiều thời gian (servo, module PLC, biến tần…).">
        <Toggle label="Phụ tùng chiến lược" checked={!!p.critical} onChange={(v) => set({ critical: v })} />
        <Field label="Thời gian mua sắm (ngày)">
          <input type="number" inputMode="numeric" value={p.leadTimeDays ?? ''} onChange={(e) => set({ leadTimeDays: e.target.value ? Number(e.target.value) : undefined })} />
        </Field>
      </Section>
      <Section>
        <Field label="Ghi chú">
          <textarea value={p.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </Section>
      <button className="btn block" onClick={save}>
        Lưu
      </button>
    </Page>
  );
}

export function PartDetail() {
  const { id } = useParams();
  const pid = Number(id);
  const nav = useNavigate();
  const p = useLiveQuery(() => db.parts.get(pid), [pid]);
  const tx = useLiveQuery(() => db.stockTx.where('partId').equals(pid).reverse().sortBy('date'), [pid]) || [];
  const bom = useLiveQuery(() => db.bom.where('partId').equals(pid).toArray(), [pid]) || [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) || [];
  const byId = useMemo(() => new Map(assets.map((a) => [a.id!, a])), [assets]);
  const [mv, setMv] = useState<{ type: 'in' | 'out' | 'adjust'; qty: string; note: string; date: string } | null>(null);
  if (p === undefined) return <Page title="…" back children={null} />;
  if (!p) return <Page title="Không tìm thấy" back children={null} />;
  const apply = async () => {
    if (!mv) return;
    const q = Number(mv.qty);
    if (isNaN(q) || q < 0) return;
    const newStock = mv.type === 'in' ? p.stock + q : mv.type === 'out' ? p.stock - q : q;
    await db.transaction('rw', db.parts, db.stockTx, async () => {
      await db.parts.update(pid, { stock: newStock });
      await db.stockTx.add({ partId: pid, type: mv.type, qty: q, date: mv.date, refType: 'manual', note: mv.note });
    });
    setMv(null);
  };
  return (
    <Page title={p.code} back right={<button className="link" onClick={() => nav(`/parts/${pid}/edit`)}>Sửa</button>}>
      <h2 style={{ margin: '8px 0 2px' }}>{p.name}</h2>
      <div className="badges">{p.critical && <Badge color="var(--red)" solid>Chiến lược</Badge>}</div>
      <div className="stats" style={{ marginTop: 12 }}>
        <div className="stat" style={{ '--c': p.stock < p.minStock ? 'var(--red)' : 'var(--green)' } as any}>
          <div className="stat-value">{fmtNum(p.stock, 2)}</div>
          <div className="stat-label">Tồn kho ({p.unit})</div>
        </div>
        <div className="stat">
          <div className="stat-value">{fmtNum(p.minStock, 2)}</div>
          <div className="stat-label">Mức tối thiểu</div>
        </div>
      </div>
      <div className="btn-row">
        <button className="btn green" onClick={() => setMv({ type: 'in', qty: '', note: '', date: today() })}>
          Nhập
        </button>
        <button className="btn" onClick={() => setMv({ type: 'out', qty: '', note: '', date: today() })}>
          Xuất
        </button>
        <button className="btn gray" onClick={() => setMv({ type: 'adjust', qty: String(p.stock), note: 'Kiểm kê', date: today() })}>
          Kiểm kê
        </button>
      </div>
      <Section title="Thông tin">
        <dl className="kv">
          {p.spec && (<><dt>Thông số</dt><dd>{p.spec}</dd></>)}
          {p.manufacturer && (<><dt>Hãng</dt><dd>{p.manufacturer}</dd></>)}
          {p.supplier && (<><dt>Nhà cung cấp</dt><dd>{p.supplier}</dd></>)}
          {p.unitPrice != null && (<><dt>Đơn giá</dt><dd>{fmtMoney(p.unitPrice)}</dd></>)}
          {p.location && (<><dt>Vị trí</dt><dd>{p.location}</dd></>)}
          {p.leadTimeDays != null && (<><dt>Thời gian mua</dt><dd>{p.leadTimeDays} ngày</dd></>)}
        </dl>
        {p.notes && <div className="pre">{p.notes}</div>}
      </Section>
      <Section title={`Dùng cho thiết bị (${bom.length})`}>
        {bom.map((b) => {
          const a = byId.get(b.assetId);
          return <Row key={b.id} title={a ? `${a.code} · ${a.name}` : '?'} sub={`Định mức ${b.qty} ${p.unit}`} onClick={() => nav(`/assets/${b.assetId}?tab=acc`)} />;
        })}
        {!bom.length && <Empty>Chưa gán vào BOM thiết bị nào</Empty>}
      </Section>
      <Section title="Lịch sử nhập / xuất">
        {tx.slice(0, 100).map((t) => (
          <Row
            key={t.id}
            title={t.type === 'in' ? `＋${t.qty}` : t.type === 'out' ? `−${t.qty}` : `= ${t.qty}`}
            sub={`${fmtDate(t.date)}${t.refType === 'wo' ? ' · Sửa chữa' : t.refType === 'pm' ? ' · Bảo trì PM' : ''}${t.assetId ? ' · ' + (byId.get(t.assetId)?.code || '') : ''}${t.note ? ' · ' + t.note : ''}`}
            onClick={t.refType === 'wo' ? () => nav(`/wo/${t.refId}`) : t.refType === 'pm' ? () => nav(`/pm/record/${t.refId}`) : undefined}
            chevron={t.refType === 'wo' || t.refType === 'pm'}
          />
        ))}
        {!tx.length && <Empty>Chưa có</Empty>}
      </Section>
      <button
        className="btn block red"
        onClick={async () => {
          if (!confirm('Xóa phụ tùng này khỏi kho và BOM?')) return;
          await db.bom.where('partId').equals(pid).delete();
          await db.stockTx.where('partId').equals(pid).delete();
          await db.parts.delete(pid);
          nav('/parts', { replace: true });
        }}
      >
        Xóa phụ tùng
      </button>
      <Sheet open={!!mv} onClose={() => setMv(null)} title={mv?.type === 'in' ? 'Nhập kho' : mv?.type === 'out' ? 'Xuất kho' : 'Kiểm kê (số lượng thực tế)'}>
        {mv && (
          <>
            <div className="group">
              <Field label={mv.type === 'adjust' ? 'Số lượng thực tế' : 'Số lượng'}>
                <input type="number" inputMode="decimal" autoFocus value={mv.qty} onChange={(e) => setMv({ ...mv, qty: e.target.value })} />
              </Field>
              <Field label="Ngày">
                <input type="date" value={mv.date} onChange={(e) => setMv({ ...mv, date: e.target.value })} />
              </Field>
              <Field label="Ghi chú (số phiếu, nơi nhận…)">
                <input value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} />
              </Field>
            </div>
            <button className="btn block" style={{ marginTop: 14 }} onClick={apply}>
              Xác nhận
            </button>
          </>
        )}
      </Sheet>
    </Page>
  );
}

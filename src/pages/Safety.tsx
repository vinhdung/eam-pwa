import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, today, type Inspection, type Person } from '../db';
import { Page, Section, Row, Field, Empty, Segmented, Sheet, Badge, useSettings, useToast } from '../components/ui';
import { AssetSelect, Files } from '../components/widgets';
import { addMonths, daysFromToday, fmtDate } from '../lib/util';
import { strictRegister } from '../lib/alerts';
import { exportRows } from '../lib/excel';

export function SafetyPage() {
  const nav = useNavigate();
  const s = useSettings();
  const [f, setF] = useState<'all' | 'bad' | 'warn'>('all');
  const rows = useLiveQuery(() => strictRegister(), []) || [];
  const list = rows.filter((r) => f === 'all' || (f === 'bad' ? r.state === 'expired' || r.state === 'none' : r.state === 'warn'));
  const bad = rows.filter((r) => r.state === 'expired' || r.state === 'none').length;
  const warn = rows.filter((r) => r.state === 'warn').length;
  const exp = () =>
    exportRows(
      'so-theo-doi-thiet-bi-nghiem-ngat',
      'Sổ theo dõi',
      rows.map((r, i) => ({
        'STT': i + 1,
        'Mã': r.asset.code,
        'Tên thiết bị': r.asset.name,
        'Nhóm': r.asset.strictGroup || '',
        'Số đăng ký': r.asset.registrationNo || '',
        'Hãng / Model': [r.asset.manufacturer, r.asset.model].filter(Boolean).join(' / '),
        'Serial': r.asset.serial || '',
        'Năm SX': r.asset.year || '',
        'Vị trí': r.asset.location || '',
        'Ngày KĐ gần nhất': r.last?.date || '',
        'Hạn KĐ': r.last?.nextDate || '',
        'Đơn vị KĐ': r.last?.org || '',
        'Số tem / BB': r.last?.certNo || '',
        'Kết quả': r.last ? (r.last.result === 'pass' ? 'Đạt' : 'Không đạt') : 'Chưa KĐ',
        'Tình trạng': r.state === 'ok' ? 'Còn hạn' : r.state === 'warn' ? `Sắp hết hạn (${r.daysLeft} ngày)` : 'CẤM VẬN HÀNH'
      }))
    );
  return (
    <Page title="Thiết bị nghiêm ngặt ATLĐ" back right={<button className="link" onClick={exp}>Xuất</button>}>
      <div className="stats">
        <div className="stat" style={{ '--c': 'var(--accent)' } as any}>
          <div className="stat-value">{rows.length}</div>
          <div className="stat-label">Thiết bị nghiêm ngặt</div>
        </div>
        <div className="stat" style={{ '--c': 'var(--red)' } as any}>
          <div className="stat-value">{bad}</div>
          <div className="stat-label">Hết hạn / chưa KĐ</div>
        </div>
        <div className="stat" style={{ '--c': 'var(--orange)' } as any}>
          <div className="stat-value">{warn}</div>
          <div className="stat-label">Sắp hết hạn (≤ {Math.max(...s.warnDays)} ngày)</div>
        </div>
      </div>
      <Segmented value={f} onChange={setF} options={[{ value: 'all', label: 'Tất cả' }, { value: 'bad', label: 'Cấm vận hành' }, { value: 'warn', label: 'Sắp hết hạn' }]} />
      <div className="group">
        {list.map((r) => (
          <Row
            key={r.asset.id}
            left={<span className="status-dot" style={{ background: r.state === 'ok' ? 'var(--green)' : r.state === 'warn' ? 'var(--orange)' : 'var(--red)' }} />}
            title={`${r.asset.code} · ${r.asset.name}`}
            sub={
              <>
                {r.asset.strictGroup || 'Chưa chọn nhóm'}
                {r.asset.registrationNo ? ` · ĐK ${r.asset.registrationNo}` : ''}
                <br />
                {r.state === 'none' ? (
                  <Badge color="var(--red)">Chưa có kiểm định</Badge>
                ) : r.state === 'expired' ? (
                  <Badge color="var(--red)">{r.last?.result === 'fail' ? 'KĐ không đạt' : `Quá hạn ${-r.daysLeft} ngày`}</Badge>
                ) : (
                  <span>
                    Hạn {fmtDate(r.last?.nextDate)} · còn {r.daysLeft} ngày
                  </span>
                )}
              </>
            }
            onClick={() => nav(`/assets/${r.asset.id}?tab=atld`)}
          />
        ))}
        {!list.length && <Empty>{rows.length ? 'Không có' : 'Chưa có thiết bị nào được đánh dấu nghiêm ngặt ATLĐ. Mở hồ sơ thiết bị › Sửa › bật “Thiết bị có yêu cầu nghiêm ngặt”.'}</Empty>}
      </div>
      <button className="btn block" style={{ marginTop: 14 }} onClick={() => nav('/safety/inspection/new')}>
        ＋ Ghi kết quả kiểm định
      </button>
      <div className="section-foot">
        Cảnh báo trước {s.warnDays.join(', ')} ngày. Thiết bị chưa kiểm định, quá hạn hoặc kiểm định không đạt được đánh dấu CẤM VẬN HÀNH. Chu kỳ kiểm định nhập theo từng lần, đối chiếu quy trình kiểm định hiện hành cho từng loại thiết bị.
      </div>
    </Page>
  );
}

export function InspectionForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [toast, setToast] = useToast();
  const [i, setI] = useState<Inspection | null>(null);
  const [cycle, setCycle] = useState(12);
  useEffect(() => {
    (async () => {
      if (id) setI((await db.inspections.get(Number(id))) || null);
      else {
        const assetId = Number(sp.get('asset')) || 0;
        const prev = assetId ? (await db.inspections.where('assetId').equals(assetId).sortBy('date')).pop() : undefined;
        let c = 12;
        if (prev) {
          const m = Math.round((+new Date(prev.nextDate) - +new Date(prev.date)) / (30.44 * 86400000));
          if (m > 0) c = m;
        }
        setCycle(c);
        setI({ assetId, date: today(), nextDate: addMonths(today(), c), result: 'pass', org: prev?.org });
      }
    })();
  }, [id]);
  if (!i) return <Page title="…" back children={null} />;
  const set = (x: Partial<Inspection>) => setI({ ...i, ...x });
  const save = async () => {
    if (!i.assetId) return setToast('Chọn thiết bị');
    const a = await db.assets.get(i.assetId);
    await db.inspections.put(i);
    if (a && !a.strict) await db.assets.update(a.id!, { strict: true });
    if (a && i.result === 'fail' && a.status !== 'stopped' && confirm('Kiểm định không đạt. Chuyển thiết bị sang "Ngừng (cấm vận hành)"?')) await db.assets.update(a.id!, { status: 'stopped' });
    if (a && i.result === 'pass' && a.status === 'stopped' && confirm('Kiểm định đạt. Cho phép vận hành trở lại?')) await db.assets.update(a.id!, { status: 'running' });
    nav(-1);
  };
  return (
    <Page title="Kết quả kiểm định" back right={<button className="link" onClick={save}><b>Lưu</b></button>}>
      {toast}
      <Section>
        <Field label="Thiết bị">
          <AssetSelect value={i.assetId} onChange={(v) => set({ assetId: v || 0 })} levels={[3, 4]} />
        </Field>
        <Field label="Ngày kiểm định">
          <input type="date" value={i.date} onChange={(e) => set({ date: e.target.value, nextDate: addMonths(e.target.value, cycle) })} />
        </Field>
        <div className="two">
          <Field label="Chu kỳ (tháng)">
            <input
              type="number"
              inputMode="numeric"
              value={cycle}
              onChange={(e) => {
                const c = Number(e.target.value);
                setCycle(c);
                if (c > 0) set({ nextDate: addMonths(i.date, c) });
              }}
            />
          </Field>
          <Field label="Hạn kiểm định kế tiếp">
            <input type="date" value={i.nextDate} onChange={(e) => set({ nextDate: e.target.value })} />
          </Field>
        </div>
        <Field label="Kết quả">
          <Segmented value={i.result} onChange={(v) => set({ result: v })} options={[{ value: 'pass', label: 'Đạt' }, { value: 'fail', label: 'Không đạt' }]} />
        </Field>
        <Field label="Đơn vị kiểm định">
          <input value={i.org || ''} onChange={(e) => set({ org: e.target.value })} />
        </Field>
        <Field label="Số tem / số biên bản">
          <input value={i.certNo || ''} onChange={(e) => set({ certNo: e.target.value })} />
        </Field>
        <Field label="Ghi chú, kiến nghị">
          <textarea value={i.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </Section>
      <Section title="Ảnh / bản scan biên bản">
        <Files ownerType="inspection" ownerId={i.id || 0} ids={i.photoIds || []} onIds={(v) => set({ photoIds: v })} accept="image/*,application/pdf" capture />
      </Section>
      <button className="btn block" onClick={save}>
        Lưu
      </button>
      {i.id && (
        <button
          className="btn block red"
          style={{ marginTop: 12 }}
          onClick={async () => {
            if (!confirm('Xóa bản ghi kiểm định?')) return;
            await db.inspections.delete(i.id!);
            nav(-1);
          }}
        >
          Xóa
        </button>
      )}
    </Page>
  );
}

export function PeoplePage() {
  const people = useLiveQuery(() => db.people.orderBy('name').toArray(), []) || [];
  const assets = useLiveQuery(() => db.assets.filter((a) => !!a.operatorIds?.length).toArray(), []) || [];
  const [edit, setEdit] = useState<Person | null>(null);
  return (
    <Page title="Nhân sự & chứng chỉ" back right={<button className="icon-btn" onClick={() => setEdit({ name: '', certGroup: 'Nhóm 3' })}>＋</button>}>
      <div className="group">
        {people.map((p) => {
          const d = daysFromToday(p.certExpiry);
          const n = assets.filter((a) => a.operatorIds!.includes(p.id!)).length;
          return (
            <Row
              key={p.id}
              title={p.name}
              sub={`${p.position || ''}${p.certGroup ? ' · ' + p.certGroup : ''}${p.certNo ? ' · CC ' + p.certNo : ''}${n ? ` · vận hành ${n} TB` : ''}`}
              value={p.certExpiry ? <span style={{ color: d < 0 ? 'var(--red)' : d <= 30 ? 'var(--orange)' : 'var(--green)' }}>{d < 0 ? 'Hết hạn' : fmtDate(p.certExpiry)}</span> : <span className="muted">Chưa có CC</span>}
              onClick={() => setEdit(p)}
            />
          );
        })}
        {!people.length && <Empty>Thêm người vận hành, kỹ thuật viên và hạn chứng chỉ huấn luyện ATLĐ.</Empty>}
      </div>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Sửa' : 'Thêm nhân sự'}>
        {edit && (
          <>
            <div className="group">
              <Field label="Họ tên">
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
              </Field>
              <Field label="Chức danh / bộ phận">
                <input value={edit.position || ''} onChange={(e) => setEdit({ ...edit, position: e.target.value })} />
              </Field>
              <div className="two">
                <Field label="Nhóm huấn luyện">
                  <select value={edit.certGroup || ''} onChange={(e) => setEdit({ ...edit, certGroup: e.target.value })}>
                    <option value="">—</option>
                    {['Nhóm 1', 'Nhóm 2', 'Nhóm 3', 'Nhóm 4', 'Nhóm 5', 'Nhóm 6'].map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Số chứng chỉ / thẻ">
                  <input value={edit.certNo || ''} onChange={(e) => setEdit({ ...edit, certNo: e.target.value })} />
                </Field>
              </div>
              <Field label="Hạn chứng chỉ">
                <input type="date" value={edit.certExpiry || ''} onChange={(e) => setEdit({ ...edit, certExpiry: e.target.value })} />
              </Field>
              <Field label="Ghi chú">
                <input value={edit.notes || ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
              </Field>
            </div>
            <div className="btn-row">
              {edit.id && (
                <button
                  className="btn red"
                  onClick={async () => {
                    if (!confirm('Xóa?')) return;
                    for (const a of assets.filter((x) => x.operatorIds!.includes(edit.id!))) await db.assets.update(a.id!, { operatorIds: a.operatorIds!.filter((x) => x !== edit.id) });
                    await db.people.delete(edit.id!);
                    setEdit(null);
                  }}
                >
                  Xóa
                </button>
              )}
              <button
                className="btn"
                onClick={async () => {
                  if (!edit.name.trim()) return;
                  await db.people.put(edit);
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

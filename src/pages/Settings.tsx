import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import QRCode from 'qrcode';
import { db, setSetting, LEVEL_NAMES, type QualityDef, type Level } from '../db';
import { Page, Section, Row, Field, Empty, Segmented, useSettings, useToast } from '../components/ui';
import { AssetSelect, ListEditor } from '../components/widgets';
import { PinSetup } from '../App';
import { exportBackup, restoreBackup, storageInfo, wipeAll } from '../lib/backup';
import { downloadTemplate, exportFullReport, importAccessories, importAssets, importBom, importOee, importParts, readTable, type ImportResult } from '../lib/excel';
import { buildPathMap, fmtDate, fmtSize } from '../lib/util';

// ===================== Settings =====================
export function SettingsPage() {
  const s = useSettings();
  const [toast, setToast] = useToast();
  const [pinMode, setPinMode] = useState(false);
  const [quality, setQuality] = useState<QualityDef[] | null>(null);
  useEffect(() => {
    if (!quality) setQuality(s.quality);
  }, [s.quality]);
  if (pinMode) return <PinSetup onDone={() => { setPinMode(false); setToast('Đã đổi PIN'); }} onCancel={() => setPinMode(false)} />;
  return (
    <Page title="Cài đặt" back>
      {toast}
      <Section title="Bảo mật">
        <Row title={s.pinHash ? 'Đổi mã PIN' : 'Tạo mã PIN'} sub="Tạo PIN mới sẽ cấp mã khôi phục mới" onClick={() => setPinMode(true)} />
        <Field label="Tự khóa sau (phút không dùng)">
          <select value={s.autoLockMin} onChange={(e) => setSetting('autoLockMin', Number(e.target.value))}>
            {[1, 2, 5, 10, 15, 30].map((m) => (
              <option key={m} value={m}>
                {m} phút
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title="Cấp chất lượng" footer="Đổi tên, mô tả, màu của 5 cấp theo quy định của đơn vị.">
        {quality?.map((q, i) => (
          <div key={q.level} className="field" style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <input type="color" value={q.color} onChange={(e) => setQuality(quality.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} style={{ width: 34, height: 34, border: 0, background: 'none', padding: 0 }} />
            <div className="grow">
              <input value={q.name} onChange={(e) => setQuality(quality.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} style={{ fontWeight: 600, border: 0, background: 'transparent', width: '100%', fontSize: 16 }} />
              <input value={q.desc} onChange={(e) => setQuality(quality.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)))} style={{ border: 0, background: 'transparent', width: '100%', fontSize: 14, color: 'var(--muted)' }} />
            </div>
          </div>
        ))}
        <div style={{ padding: 10 }}>
          <button className="btn small" onClick={async () => { await setSetting('quality', quality!); setToast('Đã lưu'); }}>
            Lưu cấp chất lượng
          </button>
        </div>
      </Section>

      <Section title="Danh mục loại hỏng">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.failureTypes} onChange={(v) => setSetting('failureTypes', v)} />
        </div>
      </Section>
      <Section title="Nhóm thiết bị nghiêm ngặt ATLĐ" footer="Đối chiếu với danh mục theo văn bản pháp luật hiện hành áp dụng tại đơn vị.">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.strictGroups} onChange={(v) => setSetting('strictGroups', v)} />
        </div>
      </Section>
      <Section title="Nhóm thiết bị">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.groups} onChange={(v) => setSetting('groups', v)} />
        </div>
      </Section>
      <Section title="Chủng loại thiết bị">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.categories} onChange={(v) => setSetting('categories', v)} />
        </div>
      </Section>
      <Section title="Xuất xứ (nước sản xuất)">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.origins} onChange={(v) => setSetting('origins', v)} />
        </div>
      </Section>
      <Section title="Hình thức tiếp nhận">
        <div style={{ padding: '4px 14px' }}>
          <ListEditor value={s.sources} onChange={(v) => setSetting('sources', v)} />
        </div>
      </Section>
      <Section title="Thông số tính toán">
        <Field label="Giờ vận hành mặc định / ngày (thiết bị mới)">
          <input type="number" inputMode="decimal" value={s.hoursPerDay} onChange={(e) => setSetting('hoursPerDay', Number(e.target.value))} />
        </Field>
        <Field label="PM “sắp đến hạn” trong (ngày)">
          <input type="number" inputMode="numeric" value={s.dueSoonDays} onChange={(e) => setSetting('dueSoonDays', Number(e.target.value))} />
        </Field>
        <Field label="Cảnh báo hết hạn kiểm định / chứng chỉ (ngày, cách nhau dấu phẩy)">
          <input
            defaultValue={s.warnDays.join(', ')}
            onBlur={(e) => {
              const v = e.target.value.split(/[,; ]+/).map(Number).filter((n) => n > 0);
              if (v.length) setSetting('warnDays', v.sort((a, b) => b - a));
            }}
          />
        </Field>
      </Section>
    </Page>
  );
}

// ===================== Data =====================
function ImportButton({ label, run, onDone }: { label: string; run: (rows: Record<string, string>[]) => Promise<ImportResult>; onDone: (msg: string) => void }) {
  return (
    <label className="row tappable">
      <div className="row-main">
        <div className="row-title">{label}</div>
      </div>
      <div className="chev">›</div>
      <input
        type="file"
        hidden
        accept=".xlsx,.csv"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const r = await run(await readTable(f));
            onDone(`Thêm ${r.added}, cập nhật ${r.updated}.${r.errors.length ? `\n${r.errors.length} dòng lỗi:\n${r.errors.slice(0, 15).join('\n')}` : ''}`);
          } catch (err: any) {
            onDone('Không đọc được tệp: ' + err.message);
          }
        }}
      />
    </label>
  );
}

export function DataPage() {
  const s = useSettings();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const info = useLiveQuery(async () => {
    const st = await storageInfo();
    const counts = {
      assets: await db.assets.count(),
      wos: await db.workOrders.count(),
      parts: await db.parts.count(),
      files: await db.files.count()
    };
    return { ...st, counts };
  }, [msg]);
  return (
    <Page title="Dữ liệu" back>
      <div className="alert info">
        <span>ℹ︎</span>
        <div>
          <b>Dữ liệu chỉ nằm trên iPhone này</b>
          Xóa app, mất máy hoặc đổi máy là mất dữ liệu nếu không có bản sao lưu. Sao lưu ít nhất mỗi tuần, lưu file vào Tệp (On My iPhone) hoặc máy tính nội bộ, không lưu lên cloud.
        </div>
      </div>
      <Section title="Sao lưu" footer={s.lastBackup ? `Lần gần nhất: ${fmtDate(s.lastBackup)}` : 'Chưa sao lưu lần nào'}>
        <Row
          title="Sao lưu đầy đủ (gồm ảnh, tài liệu)"
          onClick={async () => {
            setBusy(true);
            try {
              const n = await exportBackup(true);
              setMsg(`Đã tạo bản sao lưu ${fmtSize(n)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Row
          title="Sao lưu nhanh (không gồm ảnh)"
          onClick={async () => {
            const n = await exportBackup(false);
            setMsg(`Đã tạo bản sao lưu ${fmtSize(n)}`);
          }}
        />
        <label className="row tappable">
          <div className="row-main">
            <div className="row-title danger">Khôi phục từ bản sao lưu…</div>
            <div className="row-sub">Thay thế toàn bộ dữ liệu hiện có. PIN hiện tại được giữ nguyên.</div>
          </div>
          <input
            type="file"
            hidden
            accept=".json,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f || !confirm('Toàn bộ dữ liệu hiện tại sẽ bị thay thế bằng bản sao lưu. Tiếp tục?')) return;
              setBusy(true);
              try {
                const r = await restoreBackup(f);
                setMsg(`Đã khôi phục bản sao lưu ngày ${fmtDate(r.exportedAt)}`);
              } catch (err: any) {
                setMsg('Lỗi: ' + err.message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      </Section>
      {busy && <div className="section-foot">Đang xử lý…</div>}
      {msg && <div className="alert info" style={{ whiteSpace: 'pre-wrap' }}>{msg}</div>}

      <Section title="Nhập từ Excel" footer="Tải tệp mẫu, điền dữ liệu, rồi nhập từng sheet (lưu mỗi sheet thành tệp riêng hoặc để sheet cần nhập ở vị trí đầu tiên). Trùng mã sẽ được cập nhật.">
        <Row title="Tải tệp Excel mẫu" onClick={() => downloadTemplate()} />
        <ImportButton label="Nhập danh mục thiết bị" run={importAssets} onDone={setMsg} />
        <ImportButton label="Nhập danh mục phụ tùng" run={importParts} onDone={setMsg} />
        <ImportButton label="Nhập phụ kiện kèm theo" run={importAccessories} onDone={setMsg} />
        <ImportButton label="Nhập BOM (thiết bị – phụ tùng)" run={importBom} onDone={setMsg} />
        <ImportButton label="Nhập dữ liệu OEE" run={importOee} onDone={setMsg} />
      </Section>
      <Section title="Xuất báo cáo">
        <Row title="Xuất toàn bộ ra Excel (10 sheet)" sub="Thiết bị, sửa chữa, PM, phụ tùng, phụ kiện, BOM, kiểm định, nhân sự, cấp CL" onClick={() => exportFullReport()} />
      </Section>
      {info && (
        <Section title="Dung lượng">
          <dl className="kv">
            <dt>Thiết bị / Phiếu SC / Phụ tùng / Tệp</dt>
            <dd>
              {info.counts.assets} / {info.counts.wos} / {info.counts.parts} / {info.counts.files}
            </dd>
            <dt>Đã dùng</dt>
            <dd>{fmtSize(info.usage)}</dd>
            <dt>Lưu trữ bền vững</dt>
            <dd>{info.persisted ? 'Có' : 'Chưa (hãy cài app ra Màn hình chính)'}</dd>
          </dl>
        </Section>
      )}
      <Section title="Vùng nguy hiểm">
        <Row
          title="Xóa toàn bộ dữ liệu"
          danger
          onClick={async () => {
            if (!confirm('Xóa TOÀN BỘ dữ liệu trên máy này? Hãy chắc chắn đã sao lưu.')) return;
            if (prompt('Gõ XOA để xác nhận') !== 'XOA') return;
            await wipeAll();
            setMsg('Đã xóa toàn bộ dữ liệu');
          }}
        />
      </Section>
    </Page>
  );
}

// ===================== Labels =====================
export function LabelsPage() {
  const assets = useLiveQuery(() => db.assets.toArray(), []) || [];
  const { pathOf } = useMemo(() => buildPathMap(assets), [assets]);
  const [scope, setScope] = useState<number | null>(null);
  const [lv, setLv] = useState<'3' | '34' | 'all'>('3');
  const [imgs, setImgs] = useState<Record<number, string>>({});
  const inScope = useMemo(() => {
    if (scope == null) return assets;
    const ids = new Set<number>([scope]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const a of assets) if (a.parentId != null && ids.has(a.parentId) && !ids.has(a.id!)) { ids.add(a.id!); grew = true; }
    }
    return assets.filter((a) => ids.has(a.id!));
  }, [assets, scope]);
  const list = inScope
    .filter((a) => (lv === 'all' ? true : lv === '3' ? a.level === 3 : a.level >= 3))
    .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  useEffect(() => {
    (async () => {
      const m: Record<number, string> = {};
      for (const a of list) m[a.id!] = await QRCode.toDataURL('TB:' + a.code, { margin: 1, width: 300, errorCorrectionLevel: 'M' });
      setImgs(m);
    })();
  }, [list.map((a) => a.code).join('|')]);
  return (
    <Page title="In tem QR" back right={<button className="link" onClick={() => window.print()}>In</button>}>
      <div className="no-print">
        <div className="group">
          <Field label="Phạm vi">
            <AssetSelect value={scope} onChange={setScope} levels={[1, 2, 3] as Level[]} placeholder="Toàn bộ" />
          </Field>
        </div>
        <Segmented value={lv} onChange={setLv} options={[{ value: '3', label: LEVEL_NAMES[3] }, { value: '34', label: 'Thiết bị + Cụm' }, { value: 'all', label: 'Tất cả cấp' }]} />
        <div className="section-foot" style={{ marginBottom: 10 }}>
          {list.length} tem · Bấm “In” › chọn máy in AirPrint hoặc lưu PDF. Khổ A4, 3 tem/hàng.
        </div>
      </div>
      {!list.length ? (
        <Empty>Không có thiết bị</Empty>
      ) : (
        <div className="label-preview">
          <div className="labels">
            {list.map((a) => (
              <div className="label" key={a.id}>
                {imgs[a.id!] && <img src={imgs[a.id!]} />}
                <div className="lt">
                  <b>{a.code}</b>
                  {a.name}
                  <div style={{ fontSize: '7pt', marginTop: 2 }}>{pathOf(a.parentId)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}

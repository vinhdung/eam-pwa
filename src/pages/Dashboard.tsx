import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings, STATUS_NAMES, WO_STATUS_NAMES } from '../db';
import { Page, Section, Row, Stat, Badge, Bars, Empty, useSettings } from '../components/ui';
import { certAlerts, pmDueList, strictRegister } from '../lib/alerts';
import { daysFromToday, fmtDate, fmtNum } from '../lib/util';
import { ScanContext } from '../App';

export const STATUS_COLORS: Record<string, string> = {
  running: 'var(--green)',
  standby: 'var(--accent)',
  broken: 'var(--red)',
  maintenance: 'var(--orange)',
  stopped: 'var(--purple)',
  retired: 'var(--muted)'
};

export function dueText(daysLeft: number, hoursLeft: number) {
  const parts: string[] = [];
  if (daysLeft !== Infinity) parts.push(daysLeft < 0 ? `quá ${-daysLeft} ngày` : daysLeft === 0 ? 'hôm nay' : `còn ${daysLeft} ngày`);
  if (hoursLeft !== Infinity) parts.push(hoursLeft < 0 ? `quá ${fmtNum(-hoursLeft)} giờ chạy` : `còn ${fmtNum(hoursLeft)} giờ chạy`);
  return parts.join(' · ');
}

export default function Dashboard() {
  const nav = useNavigate();
  const s = useSettings();
  const data = useLiveQuery(async () => {
    const st = await getSettings();
    const [assets, wos, parts, dues, strict, certs] = await Promise.all([
      db.assets.toArray(),
      db.workOrders.where('status').notEqual('done').toArray(),
      db.parts.toArray(),
      pmDueList(),
      strictRegister(),
      certAlerts()
    ]);
    const equip = assets.filter((a) => a.level >= 3 && a.status !== 'retired');
    return {
      assets,
      equip,
      broken: equip.filter((a) => a.status === 'broken' || a.status === 'stopped'),
      wos,
      lowParts: parts.filter((p) => p.stock < p.minStock),
      overdue: dues.filter((d) => d.state === 'overdue'),
      soon: dues.filter((d) => d.state === 'soon'),
      strict,
      strictBad: strict.filter((r) => r.state === 'expired' || r.state === 'none'),
      strictWarn: strict.filter((r) => r.state === 'warn'),
      certs,
      backupDays: st.lastBackup ? -daysFromToday(st.lastBackup) : Infinity
    };
  }, []);
  if (!data) return <Page title="Tổng quan" large children={null} />;
  const byId = new Map(data.assets.map((a) => [a.id!, a]));
  const qDist = s.quality.map((q) => ({ label: q.name, value: data.equip.filter((a) => a.qualityLevel === q.level).length, color: q.color }));

  return (
    <Page
      title="Tổng quan"
      large
      right={
        <button className="icon-btn" onClick={() => ScanContext.open()} aria-label="Quét QR">
          ⌗ Quét
        </button>
      }
    >
      {data.strictBad.length > 0 && (
        <div className="alert" onClick={() => nav('/safety')}>
          <span>⛔</span>
          <div>
            <b>{data.strictBad.length} thiết bị nghiêm ngặt ATLĐ hết hạn hoặc chưa có kiểm định</b>
            Cấm vận hành cho đến khi kiểm định đạt.
          </div>
        </div>
      )}
      {data.backupDays > 7 && data.assets.length > 0 && (
        <div className="alert warn" onClick={() => nav('/data')}>
          <span>💾</span>
          <div>
            <b>{data.backupDays === Infinity ? 'Chưa sao lưu lần nào' : `Đã ${data.backupDays} ngày chưa sao lưu`}</b>
            Dữ liệu chỉ nằm trên iPhone này. Bấm để sao lưu ngay.
          </div>
        </div>
      )}
      <div className="stats">
        <Stat label="Thiết bị đang quản lý" value={data.equip.length} onClick={() => nav('/assets')} />
        <Stat label="Hỏng / cấm vận hành" value={data.broken.length} color="var(--red)" onClick={() => nav('/assets?f=broken')} />
        <Stat label="PM quá hạn" value={data.overdue.length} color="var(--red)" onClick={() => nav('/work?tab=pm')} />
        <Stat label={`PM trong ${s.dueSoonDays} ngày`} value={data.soon.length} color="var(--orange)" onClick={() => nav('/work?tab=pm')} />
        <Stat label="Phiếu sửa chữa mở" value={data.wos.length} color="var(--orange)" onClick={() => nav('/work?tab=wo')} />
        <Stat label="Phụ tùng dưới mức" value={data.lowParts.length} color="var(--yellow)" onClick={() => nav('/parts?f=low')} />
        <Stat label="Kiểm định sắp hết hạn" value={data.strictWarn.length} color="var(--purple)" onClick={() => nav('/safety')} />
        <Stat label="Chứng chỉ ATLĐ cần gia hạn" value={data.certs.length} color="var(--purple)" onClick={() => nav('/people')} />
      </div>

      {(data.overdue.length > 0 || data.soon.length > 0) && (
        <Section title="Bảo trì định kỳ cần làm" right={<button className="link" onClick={() => nav('/work?tab=pm')}>Tất cả</button>}>
          {[...data.overdue, ...data.soon].slice(0, 8).map((d) => (
            <Row
              key={d.plan.id}
              title={d.plan.title}
              sub={`${d.asset?.code} · ${d.asset?.name} — ${dueText(d.daysLeft, d.hoursLeft)}`}
              left={<span className="status-dot" style={{ background: d.state === 'overdue' ? 'var(--red)' : 'var(--orange)' }} />}
              onClick={() => nav(`/pm/${d.plan.id}`)}
            />
          ))}
        </Section>
      )}

      {data.wos.length > 0 && (
        <Section title="Sửa chữa đang mở" right={<button className="link" onClick={() => nav('/wo/new')}>＋ Báo hỏng</button>}>
          {data.wos
            .sort((a, b) => (a.reportedAt < b.reportedAt ? 1 : -1))
            .slice(0, 8)
            .map((w) => (
              <Row
                key={w.id}
                title={`${byId.get(w.assetId)?.name || '?'} — ${w.description}`}
                sub={
                  <>
                    {w.code} · {WO_STATUS_NAMES[w.status]} {w.safety && <Badge color="var(--red)">An toàn</Badge>}
                  </>
                }
                onClick={() => nav(`/wo/${w.id}`)}
              />
            ))}
        </Section>
      )}

      {(data.strictBad.length > 0 || data.strictWarn.length > 0) && (
        <Section title="Kiểm định ATLĐ" right={<button className="link" onClick={() => nav('/safety')}>Sổ theo dõi</button>}>
          {[...data.strictBad, ...data.strictWarn].slice(0, 6).map((r) => (
            <Row
              key={r.asset.id}
              title={`${r.asset.code} · ${r.asset.name}`}
              sub={r.state === 'none' ? 'Chưa có hồ sơ kiểm định' : `Hạn ${fmtDate(r.last?.nextDate)} — ${r.daysLeft < 0 ? `quá ${-r.daysLeft} ngày` : `còn ${r.daysLeft} ngày`}`}
              left={<span className="status-dot" style={{ background: r.state === 'warn' ? 'var(--orange)' : 'var(--red)' }} />}
              onClick={() => nav(`/assets/${r.asset.id}?tab=atld`)}
            />
          ))}
        </Section>
      )}

      {data.broken.length > 0 && (
        <Section title="Thiết bị đang hỏng / ngừng">
          {data.broken.map((a) => (
            <Row key={a.id} title={`${a.code} · ${a.name}`} sub={STATUS_NAMES[a.status]} left={<span className="status-dot" style={{ background: STATUS_COLORS[a.status] }} />} onClick={() => nav(`/assets/${a.id}`)} />
          ))}
        </Section>
      )}

      <Section title="Phân bố cấp chất lượng">
        {data.equip.length ? <Bars data={qDist} /> : <Empty>Chưa có thiết bị. Vào tab Thiết bị để thêm, hoặc nhập từ Excel ở mục Thêm › Dữ liệu.</Empty>}
      </Section>
    </Page>
  );
}

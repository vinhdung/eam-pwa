import { db, getSettings, type Asset, type Inspection, type Person } from '../db';
import { daysFromToday, pmDue, type PmDue } from './util';

export interface StrictRow {
  asset: Asset;
  last?: Inspection;
  daysLeft: number; // Infinity nếu chưa có; âm nếu quá hạn
  state: 'expired' | 'none' | 'warn' | 'ok';
}

export async function strictRegister(): Promise<StrictRow[]> {
  const s = await getSettings();
  const warn = Math.max(...s.warnDays, 0);
  const assets = (await db.assets.filter((a) => !!a.strict).toArray()).filter((a) => a.status !== 'retired');
  const ins = await db.inspections.toArray();
  return assets
    .map((a) => {
      const list = ins.filter((i) => i.assetId === a.id).sort((x, y) => (x.date < y.date ? 1 : -1));
      const last = list[0];
      const daysLeft = last ? daysFromToday(last.nextDate) : -Infinity;
      const state: StrictRow['state'] = !last ? 'none' : last.result === 'fail' || daysLeft < 0 ? 'expired' : daysLeft <= warn ? 'warn' : 'ok';
      return { asset: a, last, daysLeft, state };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export async function certAlerts(): Promise<{ person: Person; daysLeft: number }[]> {
  const s = await getSettings();
  const warn = Math.max(...s.warnDays, 0);
  return (await db.people.toArray())
    .filter((p) => p.certExpiry)
    .map((p) => ({ person: p, daysLeft: daysFromToday(p.certExpiry) }))
    .filter((x) => x.daysLeft <= warn)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export async function pmDueList(): Promise<PmDue[]> {
  const s = await getSettings();
  const [plans, assets] = await Promise.all([db.pmPlans.toArray(), db.assets.toArray()]);
  const byId = new Map(assets.map((a) => [a.id!, a]));
  return plans
    .filter((p) => p.active && byId.get(p.assetId)?.status !== 'retired')
    .map((p) => pmDue(p, byId.get(p.assetId), s.dueSoonDays))
    .sort((a, b) => Math.min(a.daysLeft, a.hoursLeft / (a.asset?.hoursPerDay || 16)) - Math.min(b.daysLeft, b.hoursLeft / (b.asset?.hoursPerDay || 16)));
}

/** Gợi ý dự trù: tồn - nhu cầu PM 90 ngày tới (theo BOM) - mức tối thiểu */
export async function purchaseSuggestions(horizonDays = 90) {
  const [parts, bom, dues] = await Promise.all([db.parts.toArray(), db.bom.toArray(), pmDueList()]);
  const demand = new Map<number, number>();
  for (const d of dues) {
    const daysLeft = Math.min(d.daysLeft, d.hoursLeft / (d.asset?.hoursPerDay || 16));
    if (daysLeft > horizonDays) continue;
    // số lần PM trong khoảng thời gian
    const interval = d.plan.intervalDays || (d.plan.intervalHours ? d.plan.intervalHours / (d.asset?.hoursPerDay || 16) : horizonDays);
    const times = Math.max(1, Math.floor((horizonDays - Math.max(0, daysLeft)) / Math.max(1, interval)) + 1);
    for (const b of bom.filter((x) => x.assetId === d.plan.assetId)) demand.set(b.partId, (demand.get(b.partId) || 0) + b.qty * times);
  }
  return parts
    .map((p) => {
      const need = demand.get(p.id!) || 0;
      const shortage = need + p.minStock - p.stock;
      return { part: p, need, suggest: Math.max(0, Math.ceil(shortage)) };
    })
    .filter((x) => x.suggest > 0 || x.part.stock < x.part.minStock)
    .sort((a, b) => Number(!!b.part.critical) - Number(!!a.part.critical) || b.suggest - a.suggest);
}

import { db, type Asset, type WorkOrder, type Part, type StockTx, type OeeRecord } from '../db';
import { addDays, daysBetween } from './util';
import { today } from '../db';

export interface Kpi {
  failures: number;
  downtimeH: number;
  repairH: number;
  periodH: number;
  mtbf: number;
  mttr: number;
  availability: number;
}

export function woDowntimeMin(w: WorkOrder) {
  if (w.downtimeMin != null) return w.downtimeMin;
  if (w.finishedAt) return Math.max(0, (+new Date(w.finishedAt) - +new Date(w.reportedAt)) / 60000);
  return 0;
}
export function woRepairMin(w: WorkOrder) {
  if (w.repairMin != null) return w.repairMin;
  if (w.startedAt && w.finishedAt) return Math.max(0, (+new Date(w.finishedAt) - +new Date(w.startedAt)) / 60000);
  return woDowntimeMin(w);
}

export function calcKpi(asset: Asset, wos: WorkOrder[], from: string, to: string, defaultHpd = 16): Kpi {
  const start = asset.commissionDate && asset.commissionDate > from ? asset.commissionDate : from;
  const days = Math.max(0, daysBetween(start, to) + 1);
  const periodH = days * (asset.hoursPerDay ?? defaultHpd);
  const list = wos.filter((w) => w.assetId === asset.id && w.reportedAt.slice(0, 10) >= from && w.reportedAt.slice(0, 10) <= to);
  const downtimeH = list.reduce((s, w) => s + woDowntimeMin(w), 0) / 60;
  const repairH = list.reduce((s, w) => s + woRepairMin(w), 0) / 60;
  const failures = list.length;
  const uptime = Math.max(0, periodH - downtimeH);
  return {
    failures,
    downtimeH,
    repairH,
    periodH,
    mtbf: failures ? uptime / failures : Infinity,
    mttr: failures ? repairH / failures : 0,
    availability: periodH ? uptime / periodH : 1
  };
}

export async function assetKpi(asset: Asset, days: number) {
  const to = today();
  const from = addDays(to, -days + 1);
  // gồm cả các cụm con
  const all = await db.assets.toArray();
  const ids = new Set<number>([asset.id!]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of all) if (a.parentId != null && ids.has(a.parentId) && !ids.has(a.id!)) { ids.add(a.id!); grew = true; }
  }
  const wos = (await db.workOrders.toArray()).filter((w) => ids.has(w.assetId)).map((w) => ({ ...w, assetId: asset.id! }));
  return calcKpi(asset, wos, from, to);
}

export function maintenanceCost(wos: WorkOrder[], tx: StockTx[], parts: Part[], from: string, to: string) {
  const price = new Map(parts.map((p) => [p.id!, p.unitPrice || 0]));
  const partsCost = tx
    .filter((t) => t.type === 'out' && t.date.slice(0, 10) >= from && t.date.slice(0, 10) <= to)
    .reduce((s, t) => s + (price.get(t.partId) || 0) * t.qty, 0);
  const labor = wos.filter((w) => w.reportedAt.slice(0, 10) >= from && w.reportedAt.slice(0, 10) <= to).reduce((s, w) => s + (w.laborCost || 0), 0);
  return { partsCost, labor, total: partsCost + labor };
}

export interface Oee {
  a: number;
  p: number;
  q: number;
  oee: number;
  plannedMin: number;
  downtimeMin: number;
  total: number;
  good: number;
}

export function calcOee(recs: OeeRecord[]): Oee {
  const plannedMin = recs.reduce((s, r) => s + r.plannedMin, 0);
  const downtimeMin = recs.reduce((s, r) => s + r.downtimeMin, 0);
  const runMin = Math.max(0, plannedMin - downtimeMin);
  const idealMin = recs.reduce((s, r) => s + (r.idealCycleSec * r.total) / 60, 0);
  const total = recs.reduce((s, r) => s + r.total, 0);
  const good = recs.reduce((s, r) => s + r.good, 0);
  const a = plannedMin ? runMin / plannedMin : 0;
  const p = runMin ? Math.min(1, idealMin / runMin) : 0;
  const q = total ? good / total : 0;
  return { a, p, q, oee: a * p * q, plannedMin, downtimeMin, total, good };
}

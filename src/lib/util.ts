import { db, type Asset, type PmPlan, type StoredFile, type PartUse, today, now } from '../db';

export const fmtDate = (s?: string) => {
  if (!s) return '';
  const d = s.slice(0, 10).split('-');
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : s;
};
export const fmtDateTime = (s?: string) => {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(+d)) return s;
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`;
};
export const fmtNum = (n?: number, digits = 0) =>
  n === undefined || n === null || isNaN(n) ? '–' : n.toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
export const fmtMoney = (n?: number) => (n ? n.toLocaleString('vi-VN') + ' đ' : '0 đ');

export const addDays = (date: string, days: number) => {
  const d = new Date(date.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
export const addMonths = (date: string, months: number) => {
  const d = new Date(date.slice(0, 10) + 'T00:00:00');
  d.setMonth(d.getMonth() + months);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
export const daysBetween = (a: string, b: string) =>
  Math.round((+new Date(b.slice(0, 10) + 'T00:00:00') - +new Date(a.slice(0, 10) + 'T00:00:00')) / 86400000);
export const daysFromToday = (date?: string) => (date ? daysBetween(today(), date) : Infinity);

export const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(+d)) return '';
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : undefined);

// ---------- PM due ----------
export interface PmDue {
  plan: PmPlan;
  asset?: Asset;
  dueDate?: string;
  dueHours?: number;
  daysLeft: number; // theo lịch
  hoursLeft: number; // theo giờ chạy
  state: 'overdue' | 'soon' | 'ok';
}

export function pmDue(plan: PmPlan, asset: Asset | undefined, soonDays: number): PmDue {
  let dueDate: string | undefined;
  let dueHours: number | undefined;
  let daysLeft = Infinity;
  let hoursLeft = Infinity;
  const base = plan.lastDate || asset?.commissionDate || today();
  if ((plan.trigger === 'time' || plan.trigger === 'both') && plan.intervalDays) {
    dueDate = addDays(base, plan.intervalDays);
    daysLeft = daysFromToday(dueDate);
  }
  if ((plan.trigger === 'hours' || plan.trigger === 'both') && plan.intervalHours) {
    dueHours = (plan.lastHours || 0) + plan.intervalHours;
    hoursLeft = dueHours - (asset?.runHours || 0);
  }
  const hpd = asset?.hoursPerDay || 16;
  const hourDays = hoursLeft === Infinity ? Infinity : hoursLeft / hpd;
  const eff = Math.min(daysLeft, hourDays);
  const state = eff < 0 ? 'overdue' : eff <= soonDays ? 'soon' : 'ok';
  return { plan, asset, dueDate, dueHours, daysLeft, hoursLeft, state };
}

// ---------- Asset helpers ----------
export async function assetPath(id?: number | null): Promise<Asset[]> {
  const path: Asset[] = [];
  let cur = id ?? null;
  let guard = 0;
  while (cur != null && guard++ < 10) {
    const a = await db.assets.get(cur);
    if (!a) break;
    path.unshift(a);
    cur = a.parentId;
  }
  return path;
}

export function buildPathMap(assets: Asset[]) {
  const byId = new Map(assets.map((a) => [a.id!, a]));
  const pathOf = (id?: number | null) => {
    const names: string[] = [];
    let cur = id ?? null;
    let g = 0;
    while (cur != null && g++ < 10) {
      const a = byId.get(cur);
      if (!a) break;
      names.unshift(a.name);
      cur = a.parentId;
    }
    return names.join(' › ');
  };
  return { byId, pathOf };
}

export async function descendantIds(id: number): Promise<number[]> {
  const all = await db.assets.toArray();
  const out: number[] = [];
  const walk = (pid: number) => {
    for (const a of all) if (a.parentId === pid) { out.push(a.id!); walk(a.id!); }
  };
  walk(id);
  return out;
}

export async function deleteAssetCascade(id: number) {
  const ids = [id, ...(await descendantIds(id))];
  await db.transaction('rw', [db.assets, db.pmPlans, db.pmRecords, db.workOrders, db.bom, db.accessories, db.inspections, db.quality, db.files, db.oee], async () => {
    for (const aid of ids) {
      await db.pmPlans.where('assetId').equals(aid).delete();
      await db.pmRecords.where('assetId').equals(aid).delete();
      await db.workOrders.where('assetId').equals(aid).delete();
      await db.bom.where('assetId').equals(aid).delete();
      await db.accessories.where('assetId').equals(aid).delete();
      await db.inspections.where('assetId').equals(aid).delete();
      await db.quality.where('assetId').equals(aid).delete();
      await db.oee.where('lineId').equals(aid).delete();
      await db.files.where('[ownerType+ownerId]').equals(['asset', aid]).delete();
      await db.assets.delete(aid);
    }
  });
}

// ---------- Stock ----------
/** Ghi xuất kho cho danh sách phụ tùng; trả về chênh lệch so với lần ghi trước (để cập nhật phiếu). */
export async function syncPartsUsage(refType: 'wo' | 'pm', refId: number, assetId: number, parts: PartUse[], date: string) {
  await db.transaction('rw', db.stockTx, db.parts, async () => {
    const old = await db.stockTx.where('refId').equals(refId).filter((t) => t.refType === refType).toArray();
    for (const t of old) {
      const p = await db.parts.get(t.partId);
      if (p) await db.parts.update(p.id!, { stock: p.stock + t.qty });
      await db.stockTx.delete(t.id!);
    }
    for (const u of parts) {
      if (!u.partId || !u.qty) continue;
      const p = await db.parts.get(u.partId);
      if (!p) continue;
      await db.parts.update(p.id!, { stock: p.stock - u.qty });
      await db.stockTx.add({ partId: u.partId, type: 'out', qty: u.qty, date, refType, refId, assetId });
    }
  });
}

export async function partsCost(parts: PartUse[]) {
  let sum = 0;
  for (const u of parts) {
    const p = await db.parts.get(u.partId);
    sum += (p?.unitPrice || 0) * u.qty;
  }
  return sum;
}

// ---------- Files ----------
export async function compressImage(file: File, maxDim = 1600, quality = 0.75): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b || file), 'image/jpeg', quality));
  } catch {
    return file;
  }
}

export async function saveFile(ownerType: StoredFile['ownerType'], ownerId: number, file: File): Promise<number> {
  const isImg = file.type.startsWith('image/');
  const blob = isImg ? await compressImage(file) : file;
  return db.files.add({
    ownerType,
    ownerId,
    name: file.name || (isImg ? 'anh.jpg' : 'tep'),
    mime: isImg ? 'image/jpeg' : file.type || 'application/octet-stream',
    size: blob.size,
    blob,
    createdAt: now()
  });
}

export const fmtSize = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB');

export async function nextWoCode(): Promise<string> {
  const y = new Date().getFullYear();
  const prefix = `SC${y}-`;
  const list = await db.workOrders.filter((w) => w.code.startsWith(prefix)).toArray();
  const max = list.reduce((m, w) => Math.max(m, parseInt(w.code.slice(prefix.length)) || 0), 0);
  return prefix + String(max + 1).padStart(4, '0');
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** iOS: ưu tiên chia sẻ (Lưu vào Tệp) nếu có Web Share; nếu không thì tải xuống. */
export async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  const nav: any = navigator;
  if (nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
  }
  download(blob, name);
}

// ---------- Tuổi thiết bị ----------
export const yearOf = (s?: string) => {
  if (!s) return undefined;
  const m = String(s).match(/(19|20)\d{2}/);
  return m ? Number(m[0]) : undefined;
};
export const opYearOf = (a: { opYear?: string; commissionDate?: string }) => yearOf(a.opYear) ?? yearOf(a.commissionDate);
export const ageFrom = (y?: number) => (y ? Math.max(0, new Date().getFullYear() - y) : undefined);
export const AGE_BUCKETS = [
  { label: 'Dưới 5 năm', min: 0, max: 4 },
  { label: '5 – 10 năm', min: 5, max: 10 },
  { label: '11 – 20 năm', min: 11, max: 20 },
  { label: '21 – 30 năm', min: 21, max: 30 },
  { label: 'Trên 30 năm', min: 31, max: 999 }
];
export const ageBucket = (age?: number) => (age == null ? 'Chưa rõ' : AGE_BUCKETS.find((b) => age >= b.min && age <= b.max)!.label);

import { db, now, today, getSettings, setSetting, LEVEL_NAMES, STATUS_NAMES, type Asset, type AssetStatus, type Level } from '../db';
import { shareOrDownload } from './util';

type RowObj = Record<string, string | number | boolean | null | undefined>;

async function ExcelJS() {
  const m: any = await import('exceljs');
  return m.default || m;
}

export async function exportSheets(filename: string, sheets: { name: string; rows: RowObj[]; headers?: string[] }[]) {
  const X = await ExcelJS();
  const wb = new X.Workbook();
  wb.created = new Date();
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31));
    const headers = sh.headers || (sh.rows[0] ? Object.keys(sh.rows[0]) : []);
    ws.columns = headers.map((h) => ({
      header: h,
      key: h,
      width: Math.min(50, Math.max(10, h.length + 2, ...sh.rows.slice(0, 200).map((r) => String(r[h] ?? '').length + 2)))
    }));
    for (const r of sh.rows) ws.addRow(r);
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
    head.alignment = { vertical: 'middle', wrapText: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (headers.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  }
  const buf = await wb.xlsx.writeBuffer();
  await shareOrDownload(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${filename}-${today()}.xlsx`);
}

export const exportRows = (filename: string, sheet: string, rows: RowObj[], headers?: string[]) => exportSheets(filename, [{ name: sheet, rows, headers }]);

function cellText(v: any): string {
  if (v == null) return '';
  if (v instanceof Date) {
    const z = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${z(v.getMonth() + 1)}-${z(v.getDate())}`;
  }
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if ('text' in v) return String(v.text);
    if ('richText' in v) return v.richText.map((t: any) => t.text).join('');
  }
  return String(v).trim();
}

/** Đọc sheet đầu tiên của xlsx hoặc csv -> mảng object theo dòng tiêu đề */
export async function readTable(file: File): Promise<Record<string, string>[]> {
  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
    const parse = (l: string) => {
      const out: string[] = [];
      let cur = '';
      let q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (c === '"') {
          if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q;
        } else if (c === sep && !q) { out.push(cur); cur = ''; } else cur += c;
      }
      out.push(cur);
      return out.map((s) => s.trim());
    };
    const head = parse(lines[0]);
    return lines.slice(1).map((l) => {
      const cells = parse(l);
      const o: Record<string, string> = {};
      head.forEach((h, i) => (o[h] = cells[i] ?? ''));
      return o;
    });
  }
  const X = await ExcelJS();
  const wb = new X.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  const head: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c: any, col: number) => (head[col] = cellText(c.value)));
  const rows: Record<string, string>[] = [];
  ws.eachRow((row: any, n: number) => {
    if (n === 1) return;
    const o: Record<string, string> = {};
    let any = false;
    head.forEach((h, col) => {
      if (!h) return;
      const v = cellText(row.getCell(col).value);
      if (v) any = true;
      o[h] = v;
    });
    if (any) rows.push(o);
  });
  return rows;
}

const pick = (r: Record<string, string>, ...keys: string[]) => {
  for (const k of keys) {
    const hit = Object.keys(r).find((x) => x.toLowerCase().replace(/\s+/g, ' ').trim() === k.toLowerCase());
    if (hit && r[hit]) return r[hit];
  }
  return '';
};
const num = (s: string) => {
  if (!s) return undefined;
  const n = Number(s.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return isNaN(n) ? undefined : n;
};
const yes = (s: string) => /^(x|có|co|yes|y|1|true|v)$/i.test(s.trim());
const date = (s: string) => {
  if (!s) return undefined;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return s.slice(0, 10);
};

// ---------- Templates ----------
export const ASSET_HEADERS = ['Cấp', 'Mã', 'Tên', 'Mã xưởng', 'Mã cấp trên', 'Nhóm', 'Chủng loại', 'Xuất xứ', 'Hãng', 'Model', 'Serial', 'Hình thức tiếp nhận', 'Năm SX', 'Năm vận hành', 'Ngày đưa vào SD', 'Cấp chất lượng', 'Trạng thái', 'Vị trí', 'Giờ VH/ngày', 'Giờ chạy', 'Nghiêm ngặt ATLĐ', 'Nhóm ATLĐ', 'Số đăng ký', 'Thông số', 'Ghi chú'];
export const PART_HEADERS = ['Mã', 'Tên', 'Thông số', 'ĐVT', 'Hãng', 'Nhà cung cấp', 'Tồn kho', 'Tối thiểu', 'Đơn giá', 'Vị trí', 'Chiến lược', 'Thời gian mua (ngày)', 'Ghi chú'];
export const ACC_HEADERS = ['Mã thiết bị', 'Mã phụ kiện', 'Tên phụ kiện', 'ĐVT', 'SL biên bản', 'SL thực có', 'Tình trạng', 'Nơi cất giữ', 'Ghi chú'];
export const BOM_HEADERS = ['Mã thiết bị', 'Mã phụ tùng', 'Định mức', 'Ghi chú'];
export const OEE_HEADERS = ['Mã dây chuyền', 'Ngày', 'Ca', 'Thời gian kế hoạch (phút)', 'Thời gian dừng (phút)', 'Cycle time chuẩn (giây)', 'Tổng sản phẩm', 'Sản phẩm đạt', 'Ghi chú'];

export async function downloadTemplate() {
  await exportSheets('mau-nhap-lieu', [
    {
      name: 'Thiết bị',
      headers: ASSET_HEADERS,
      rows: [
        { 'Cấp': 'Xưởng', 'Mã': 'X1', 'Tên': 'Xưởng Cao su 1', 'Trạng thái': 'Đang chạy' },
        { 'Cấp': 'Dây chuyền', 'Mã': 'X1-L1', 'Tên': 'Dây chuyền lưu hóa 1', 'Mã cấp trên': 'X1', 'Trạng thái': 'Đang chạy' },
        { 'Cấp': 'Thiết bị', 'Mã': 'X1-L1-EP01', 'Tên': 'Máy ép lưu hóa 250T', 'Mã cấp trên': 'X1-L1', 'Nhóm': 'Thiết bị công nghệ cao su', 'Chủng loại': 'Máy ép lưu hóa', 'Xuất xứ': 'Đài Loan', 'Hãng': '', 'Hình thức tiếp nhận': 'Mua mới', 'Năm SX': 2015, 'Năm vận hành': 2016, 'Cấp chất lượng': 2, 'Trạng thái': 'Đang chạy', 'Giờ VH/ngày': 16, 'Nghiêm ngặt ATLĐ': '', 'Thông số': 'PLC Mitsubishi FX5U, servo…' },
        { 'Cấp': 'Cụm', 'Mã': 'X1-L1-EP01-TL', 'Tên': 'Cụm thủy lực', 'Mã cấp trên': 'X1-L1-EP01', 'Trạng thái': 'Đang chạy' },
        { 'Cấp': 'Thiết bị', 'Mã': 'X1-NK01', 'Tên': 'Máy nén khí trục vít 37kW', 'Mã xưởng': 'X1', 'Cấp chất lượng': 2, 'Trạng thái': 'Đang chạy', 'Nghiêm ngặt ATLĐ': 'x', 'Nhóm ATLĐ': 'Máy nén khí', 'Số đăng ký': '' }
      ]
    },
    { name: 'Phụ tùng', headers: PART_HEADERS, rows: [{ 'Mã': 'PT-0001', 'Tên': 'Gioăng xi lanh thủy lực', 'ĐVT': 'bộ', 'Tồn kho': 4, 'Tối thiểu': 2, 'Đơn giá': 350000, 'Chiến lược': '' }] },
    { name: 'Phụ kiện kèm theo', headers: ACC_HEADERS, rows: [{ 'Mã thiết bị': 'X1-L1-EP01', 'Tên phụ kiện': 'Bộ cờ lê chuyên dùng', 'ĐVT': 'bộ', 'SL biên bản': 1, 'SL thực có': 1, 'Tình trạng': 'Tốt' }] },
    { name: 'BOM', headers: BOM_HEADERS, rows: [{ 'Mã thiết bị': 'X1-L1-EP01', 'Mã phụ tùng': 'PT-0001', 'Định mức': 1 }] },
    { name: 'OEE', headers: OEE_HEADERS, rows: [{ 'Mã dây chuyền': 'X1-L1', 'Ngày': today(), 'Ca': '1', 'Thời gian kế hoạch (phút)': 480, 'Thời gian dừng (phút)': 45, 'Cycle time chuẩn (giây)': 30, 'Tổng sản phẩm': 800, 'Sản phẩm đạt': 780 }] }
  ]);
}

// ---------- Imports ----------
export interface ImportResult { added: number; updated: number; errors: string[] }

const levelOf = (s: string): Level | undefined => {
  const t = s.toLowerCase();
  if (/^[1-4]$/.test(t)) return Number(t) as Level;
  if (t.includes('xưởng')) return 1;
  if (t.includes('dây')) return 2;
  if (t.includes('cụm') || t.includes('bộ phận')) return 4;
  if (t.includes('thiết bị') || t.includes('máy')) return 3;
  return undefined;
};
const statusOf = (s: string): AssetStatus => {
  const t = s.toLowerCase();
  const hit = (Object.entries(STATUS_NAMES) as [AssetStatus, string][]).find(([, v]) => v.toLowerCase().startsWith(t) || t.startsWith(v.toLowerCase().split(' ')[0]));
  if (t.includes('hỏng')) return 'broken';
  if (t.includes('bảo trì')) return 'maintenance';
  if (t.includes('dự phòng')) return 'standby';
  if (t.includes('thanh lý')) return 'retired';
  if (t.includes('ngừng') || t.includes('cấm')) return 'stopped';
  return hit ? hit[0] : 'running';
};

export async function importAssets(rows: Record<string, string>[]): Promise<ImportResult> {
  const res = await importAssetsInner(rows);
  // bổ sung giá trị mới vào danh mục
  const st = await getSettings();
  const all = await db.assets.toArray();
  const extend = async (key: 'categories' | 'groups' | 'origins' | 'sources', vals: (string | undefined)[]) => {
    const cur = st[key];
    const add = [...new Set(vals.filter((v): v is string => !!v && !cur.includes(v)))];
    if (add.length) await setSetting(key, [...cur, ...add]);
  };
  await extend('categories', all.map((a) => a.category));
  await extend('groups', all.map((a) => a.equipGroup));
  await extend('origins', all.map((a) => a.origin));
  await extend('sources', all.map((a) => a.source));
  return res;
}

async function importAssetsInner(rows: Record<string, string>[]): Promise<ImportResult> {
  const res: ImportResult = { added: 0, updated: 0, errors: [] };
  const sorted = rows
    .map((r, i) => ({ r, i, level: levelOf(pick(r, 'Cấp')) }))
    .sort((a, b) => (a.level || 3) - (b.level || 3));
  for (const { r, i, level } of sorted) {
    const code = pick(r, 'Mã').toUpperCase();
    const name = pick(r, 'Tên');
    if (!code || !name) { res.errors.push(`Dòng ${i + 2}: thiếu mã hoặc tên`); continue; }
    if (!level) { res.errors.push(`Dòng ${i + 2}: cột Cấp không hợp lệ (Xưởng/Dây chuyền/Thiết bị/Cụm)`); continue; }
    const pcode = (pick(r, 'Mã cấp trên') || (level > 1 ? pick(r, 'Mã xưởng') : '')).toUpperCase();
    let parentId: number | null = null;
    if (pcode) {
      const p = await db.assets.where('code').equals(pcode).first();
      if (!p) { res.errors.push(`Dòng ${i + 2}: không thấy mã cấp trên ${pcode}`); continue; }
      parentId = p.id!;
    }
    const q = num(pick(r, 'Cấp chất lượng', 'Cấp CL'));
    const strict = yes(pick(r, 'Nghiêm ngặt ATLĐ', 'Nghiêm ngặt'));
    const data: Partial<Asset> = {
      level,
      parentId,
      code,
      name,
      category: pick(r, 'Chủng loại', 'Loại') || undefined,
      equipGroup: pick(r, 'Nhóm', 'Nhóm thiết bị') || undefined,
      origin: pick(r, 'Xuất xứ', 'Nước sản xuất') || undefined,
      source: pick(r, 'Hình thức tiếp nhận') || undefined,
      opYear: (pick(r, 'Năm vận hành', 'Năm đưa vào vận hành').match(/(19|20)\d{2}/) || [])[0] || (date(pick(r, 'Ngày đưa vào SD')) || '').slice(0, 4) || undefined,
      manufacturer: pick(r, 'Hãng') || undefined,
      model: pick(r, 'Model') || undefined,
      serial: pick(r, 'Serial') || undefined,
      year: (pick(r, 'Năm SX', 'Năm sản xuất').match(/(19|20)\d{2}/) || [])[0] || undefined,
      commissionDate: date(pick(r, 'Ngày đưa vào SD')),
      qualityLevel: q && q >= 1 && q <= 5 ? q : undefined,
      status: statusOf(pick(r, 'Trạng thái')),
      location: pick(r, 'Vị trí') || undefined,
      hoursPerDay: num(pick(r, 'Giờ VH/ngày')),
      runHours: num(pick(r, 'Giờ chạy')),
      strict: strict || undefined,
      strictGroup: pick(r, 'Nhóm ATLĐ') || undefined,
      registrationNo: pick(r, 'Số đăng ký') || undefined,
      specs: pick(r, 'Thông số') || undefined,
      notes: pick(r, 'Ghi chú') || undefined,
      updatedAt: now()
    };
    Object.keys(data).forEach((k) => (data as any)[k] === undefined && delete (data as any)[k]);
    const ex = await db.assets.where('code').equals(code).first();
    if (ex) {
      await db.assets.update(ex.id!, data);
      res.updated++;
    } else {
      const id = await db.assets.add({ ...(data as Asset), createdAt: now() });
      if (data.qualityLevel) await db.quality.add({ assetId: id, date: today(), to: data.qualityLevel, reason: 'Nhập từ Excel' });
      res.added++;
    }
  }
  return res;
}

export async function importParts(rows: Record<string, string>[]): Promise<ImportResult> {
  const res: ImportResult = { added: 0, updated: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    const code = pick(r, 'Mã').toUpperCase();
    const name = pick(r, 'Tên');
    if (!code || !name) { res.errors.push(`Dòng ${i + 2}: thiếu mã hoặc tên`); continue; }
    const stock = num(pick(r, 'Tồn kho', 'Tồn')) ?? 0;
    const data: any = {
      code, name,
      spec: pick(r, 'Thông số') || undefined,
      unit: pick(r, 'ĐVT') || 'cái',
      manufacturer: pick(r, 'Hãng') || undefined,
      supplier: pick(r, 'Nhà cung cấp') || undefined,
      minStock: num(pick(r, 'Tối thiểu')) ?? 0,
      unitPrice: num(pick(r, 'Đơn giá')),
      location: pick(r, 'Vị trí') || undefined,
      critical: yes(pick(r, 'Chiến lược')) || undefined,
      leadTimeDays: num(pick(r, 'Thời gian mua (ngày)')),
      notes: pick(r, 'Ghi chú') || undefined
    };
    Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);
    const ex = await db.parts.where('code').equals(code).first();
    if (ex) {
      await db.parts.update(ex.id!, { ...data, stock });
      if (stock !== ex.stock) await db.stockTx.add({ partId: ex.id!, type: 'adjust', qty: stock, date: today(), refType: 'manual', note: 'Nhập Excel' });
      res.updated++;
    } else {
      const id = await db.parts.add({ ...data, stock });
      if (stock) await db.stockTx.add({ partId: id, type: 'adjust', qty: stock, date: today(), refType: 'manual', note: 'Tồn đầu kỳ (Excel)' });
      res.added++;
    }
  }
  return res;
}

export async function importAccessories(rows: Record<string, string>[]): Promise<ImportResult> {
  const res: ImportResult = { added: 0, updated: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    const acode = pick(r, 'Mã thiết bị').toUpperCase();
    const name = pick(r, 'Tên phụ kiện', 'Tên');
    const a = await db.assets.where('code').equals(acode).first();
    if (!a) { res.errors.push(`Dòng ${i + 2}: không thấy thiết bị ${acode}`); continue; }
    if (!name) { res.errors.push(`Dòng ${i + 2}: thiếu tên phụ kiện`); continue; }
    const doc = num(pick(r, 'SL biên bản')) ?? 1;
    await db.accessories.add({
      assetId: a.id!, name,
      code: pick(r, 'Mã phụ kiện') || undefined,
      unit: pick(r, 'ĐVT') || 'cái',
      qtyDoc: doc,
      qtyActual: num(pick(r, 'SL thực có')) ?? doc,
      condition: pick(r, 'Tình trạng') || undefined,
      location: pick(r, 'Nơi cất giữ') || undefined,
      notes: pick(r, 'Ghi chú') || undefined
    });
    res.added++;
  }
  return res;
}

export async function importBom(rows: Record<string, string>[]): Promise<ImportResult> {
  const res: ImportResult = { added: 0, updated: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    const a = await db.assets.where('code').equals(pick(r, 'Mã thiết bị').toUpperCase()).first();
    const p = await db.parts.where('code').equals(pick(r, 'Mã phụ tùng').toUpperCase()).first();
    if (!a || !p) { res.errors.push(`Dòng ${i + 2}: không thấy ${!a ? 'thiết bị' : 'phụ tùng'}`); continue; }
    const ex = await db.bom.where('assetId').equals(a.id!).filter((b) => b.partId === p.id).first();
    const qty = num(pick(r, 'Định mức')) ?? 1;
    if (ex) { await db.bom.update(ex.id!, { qty, note: pick(r, 'Ghi chú') || ex.note }); res.updated++; }
    else { await db.bom.add({ assetId: a.id!, partId: p.id!, qty, note: pick(r, 'Ghi chú') || undefined }); res.added++; }
  }
  return res;
}

export async function importOee(rows: Record<string, string>[]): Promise<ImportResult> {
  const res: ImportResult = { added: 0, updated: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    const a = await db.assets.where('code').equals(pick(r, 'Mã dây chuyền', 'Mã thiết bị').toUpperCase()).first();
    if (!a) { res.errors.push(`Dòng ${i + 2}: không thấy mã dây chuyền`); continue; }
    const planned = num(pick(r, 'Thời gian kế hoạch (phút)'));
    const total = num(pick(r, 'Tổng sản phẩm'));
    if (!planned || total == null) { res.errors.push(`Dòng ${i + 2}: thiếu thời gian kế hoạch hoặc sản lượng`); continue; }
    await db.oee.add({
      lineId: a.id!,
      date: date(pick(r, 'Ngày')) || today(),
      shift: pick(r, 'Ca') || '1',
      plannedMin: planned,
      downtimeMin: num(pick(r, 'Thời gian dừng (phút)')) ?? 0,
      idealCycleSec: num(pick(r, 'Cycle time chuẩn (giây)')) ?? a.idealCycleSec ?? 0,
      total,
      good: num(pick(r, 'Sản phẩm đạt')) ?? total,
      notes: pick(r, 'Ghi chú') || undefined
    });
    if (!a.oeeEnabled) await db.assets.update(a.id!, { oeeEnabled: true });
    res.added++;
  }
  return res;
}

// ---------- Full report export ----------
export async function exportFullReport() {
  const [assets, wos, plans, recs, parts, acc, ins, people, bom, quality] = await Promise.all([
    db.assets.toArray(), db.workOrders.toArray(), db.pmPlans.toArray(), db.pmRecords.toArray(), db.parts.toArray(),
    db.accessories.toArray(), db.inspections.toArray(), db.people.toArray(), db.bom.toArray(), db.quality.toArray()
  ]);
  const A = new Map(assets.map((a) => [a.id!, a]));
  const P = new Map(parts.map((p) => [p.id!, p]));
  const code = (id: number | null | undefined) => (id != null ? A.get(id)?.code || '' : '');
  const rootWs = (a: Asset) => {
    let cur: Asset | undefined = a;
    let g = 0;
    while (cur && cur.level !== 1 && g++ < 10) cur = cur.parentId != null ? A.get(cur.parentId) : undefined;
    return cur?.level === 1 ? cur.id! : null;
  };
  await exportSheets('bao-cao-thiet-bi', [
    {
      name: 'Thiết bị',
      headers: ASSET_HEADERS,
      rows: assets.map((a) => ({
        'Cấp': LEVEL_NAMES[a.level], 'Mã': a.code, 'Tên': a.name, 'Mã xưởng': a.level > 1 ? code(rootWs(a)) : '', 'Mã cấp trên': code(a.parentId), 'Nhóm': a.equipGroup, 'Chủng loại': a.category, 'Xuất xứ': a.origin, 'Hãng': a.manufacturer, 'Model': a.model,
        'Serial': a.serial, 'Hình thức tiếp nhận': a.source, 'Năm SX': a.year, 'Năm vận hành': a.opYear || a.commissionDate?.slice(0, 4), 'Ngày đưa vào SD': a.commissionDate, 'Cấp chất lượng': a.qualityLevel, 'Trạng thái': STATUS_NAMES[a.status], 'Vị trí': a.location,
        'Giờ VH/ngày': a.hoursPerDay, 'Giờ chạy': a.runHours, 'Nghiêm ngặt ATLĐ': a.strict ? 'x' : '', 'Nhóm ATLĐ': a.strictGroup, 'Số đăng ký': a.registrationNo, 'Thông số': a.specs, 'Ghi chú': a.notes
      }))
    },
    {
      name: 'Sửa chữa',
      rows: wos.map((w) => ({
        'Số phiếu': w.code, 'Mã TB': code(w.assetId), 'Tên TB': A.get(w.assetId)?.name, 'Báo hỏng': w.reportedAt.slice(0, 16).replace('T', ' '), 'Hoàn thành': w.finishedAt?.slice(0, 16).replace('T', ' '),
        'Trạng thái': w.status, 'Ưu tiên': w.priority, 'Loại hỏng': w.failureType, 'Hiện tượng': w.description, 'Dừng máy (phút)': w.downtimeMin, 'Sửa (phút)': w.repairMin,
        'Khắc phục': w.fix, '5 Why': (w.causes || []).join(' → '), 'Nguyên nhân gốc': w.rootCause, 'Phòng ngừa': w.prevention, 'Sự cố an toàn': w.safety ? 'x' : '', 'Người thực hiện': w.performer,
        'Phụ tùng': w.parts.map((u) => `${P.get(u.partId)?.code}×${u.qty}`).join(', '), 'Chi phí khác': w.laborCost
      }))
    },
    {
      name: 'Kế hoạch PM',
      rows: plans.map((p) => ({ 'Mã TB': code(p.assetId), 'Công việc': p.title, 'Theo': p.trigger, 'Chu kỳ ngày': p.intervalDays, 'Chu kỳ giờ': p.intervalHours, 'Lần gần nhất': p.lastDate, 'Giờ lần gần nhất': p.lastHours, 'Áp dụng': p.active ? 'x' : '', 'Checklist': p.checklist.join('; ') }))
    },
    {
      name: 'Lịch sử PM',
      rows: recs.map((r) => ({ 'Ngày': r.date, 'Mã TB': code(r.assetId), 'Công việc': plans.find((p) => p.id === r.planId)?.title, 'Giờ chạy': r.hours, 'Người thực hiện': r.performer, 'Không đạt': r.results.filter((x) => !x.ok).map((x) => x.item).join('; '), 'Ghi chú': r.notes }))
    },
    { name: 'Phụ tùng', headers: PART_HEADERS, rows: parts.map((p) => ({ 'Mã': p.code, 'Tên': p.name, 'Thông số': p.spec, 'ĐVT': p.unit, 'Hãng': p.manufacturer, 'Nhà cung cấp': p.supplier, 'Tồn kho': p.stock, 'Tối thiểu': p.minStock, 'Đơn giá': p.unitPrice, 'Vị trí': p.location, 'Chiến lược': p.critical ? 'x' : '', 'Thời gian mua (ngày)': p.leadTimeDays, 'Ghi chú': p.notes })) },
    { name: 'Phụ kiện kèm theo', headers: ACC_HEADERS, rows: acc.map((x) => ({ 'Mã thiết bị': code(x.assetId), 'Mã phụ kiện': x.code, 'Tên phụ kiện': x.name, 'ĐVT': x.unit, 'SL biên bản': x.qtyDoc, 'SL thực có': x.qtyActual, 'Tình trạng': x.condition, 'Nơi cất giữ': x.location, 'Ghi chú': x.notes })) },
    { name: 'BOM', headers: BOM_HEADERS, rows: bom.map((b) => ({ 'Mã thiết bị': code(b.assetId), 'Mã phụ tùng': P.get(b.partId)?.code, 'Định mức': b.qty, 'Ghi chú': b.note })) },
    { name: 'Kiểm định ATLĐ', rows: ins.map((i) => ({ 'Mã TB': code(i.assetId), 'Tên TB': A.get(i.assetId)?.name, 'Nhóm': A.get(i.assetId)?.strictGroup, 'Số đăng ký': A.get(i.assetId)?.registrationNo, 'Ngày KĐ': i.date, 'Hạn KĐ': i.nextDate, 'Đơn vị KĐ': i.org, 'Số tem/BB': i.certNo, 'Kết quả': i.result === 'pass' ? 'Đạt' : 'Không đạt', 'Ghi chú': i.notes })) },
    { name: 'Nhân sự ATLĐ', rows: people.map((p) => ({ 'Họ tên': p.name, 'Chức danh': p.position, 'Nhóm huấn luyện': p.certGroup, 'Số chứng chỉ': p.certNo, 'Hạn chứng chỉ': p.certExpiry })) },
    { name: 'Lịch sử cấp CL', rows: quality.map((q) => ({ 'Mã TB': code(q.assetId), 'Ngày': q.date, 'Từ cấp': q.from, 'Lên/xuống cấp': q.to, 'Lý do': q.reason, 'Biên bản': q.docRef })) }
  ]);
}

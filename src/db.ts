import Dexie, { type Table } from 'dexie';

export type Level = 1 | 2 | 3 | 4; // 1 Xưởng, 2 Dây chuyền, 3 Thiết bị, 4 Cụm
export const LEVEL_NAMES: Record<Level, string> = { 1: 'Xưởng', 2: 'Dây chuyền', 3: 'Thiết bị', 4: 'Cụm / bộ phận' };

export type AssetStatus = 'running' | 'standby' | 'broken' | 'maintenance' | 'stopped' | 'retired';
export const STATUS_NAMES: Record<AssetStatus, string> = {
  running: 'Đang chạy',
  standby: 'Dự phòng',
  broken: 'Hỏng',
  maintenance: 'Đang bảo trì',
  stopped: 'Ngừng (cấm vận hành)',
  retired: 'Thanh lý'
};

export interface Asset {
  id?: number;
  level: Level;
  parentId: number | null;
  code: string;
  name: string;
  category?: string; // chủng loại
  equipGroup?: string; // nhóm thiết bị
  origin?: string; // xuất xứ (nước sản xuất)
  source?: string; // hình thức tiếp nhận
  opYear?: string; // năm đưa vào vận hành
  manufacturer?: string;
  model?: string;
  serial?: string;
  year?: string;
  commissionDate?: string;
  location?: string;
  manager?: string; // người phụ trách (xưởng)
  phone?: string;
  status: AssetStatus;
  qualityLevel?: number; // 1..5
  specs?: string;
  notes?: string;
  hoursPerDay?: number; // giờ vận hành kế hoạch/ngày
  runHours?: number; // số đồng hồ giờ chạy hiện tại
  runHoursAt?: string;
  // ATLĐ
  strict?: boolean;
  strictGroup?: string;
  registrationNo?: string;
  operatorIds?: number[];
  // OEE
  oeeEnabled?: boolean;
  idealCycleSec?: number;
  photoIds?: number[];
  createdAt: string;
  updatedAt: string;
}

export interface QualityChange {
  id?: number;
  assetId: number;
  date: string;
  from?: number;
  to: number;
  reason?: string;
  docRef?: string;
}

export interface PmPlan {
  id?: number;
  assetId: number;
  title: string;
  trigger: 'time' | 'hours' | 'both';
  intervalDays?: number;
  intervalHours?: number;
  lastDate?: string;
  lastHours?: number;
  checklist: string[];
  estMinutes?: number;
  active: boolean;
  notes?: string;
}

export interface PartUse { partId: number; qty: number }

export interface PmRecord {
  id?: number;
  planId: number;
  assetId: number;
  date: string;
  hours?: number;
  results: { item: string; ok: boolean; note?: string }[];
  performer?: string;
  durationMin?: number;
  notes?: string;
  parts: PartUse[];
  photoIds?: number[];
}

export type WoStatus = 'reported' | 'inprogress' | 'waiting' | 'done';
export const WO_STATUS_NAMES: Record<WoStatus, string> = {
  reported: 'Báo hỏng',
  inprogress: 'Đang sửa',
  waiting: 'Chờ phụ tùng',
  done: 'Hoàn thành'
};
export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export const PRIORITY_NAMES: Record<Priority, string> = { low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn cấp' };

export interface WorkOrder {
  id?: number;
  code: string;
  assetId: number;
  status: WoStatus;
  priority: Priority;
  failureType: string;
  description: string;
  reportedAt: string;
  startedAt?: string;
  finishedAt?: string;
  downtimeMin?: number; // thời gian dừng máy (phút)
  repairMin?: number; // thời gian sửa (phút)
  causes?: string[]; // 5 Why
  rootCause?: string;
  fix?: string;
  prevention?: string;
  safety?: boolean;
  safetyNote?: string;
  performer?: string;
  laborCost?: number;
  parts: PartUse[];
  photoBefore?: number[];
  photoAfter?: number[];
}

export interface Part {
  id?: number;
  code: string;
  name: string;
  spec?: string;
  unit: string;
  manufacturer?: string;
  supplier?: string;
  stock: number;
  minStock: number;
  unitPrice?: number;
  location?: string;
  critical?: boolean;
  leadTimeDays?: number;
  notes?: string;
}

export interface StockTx {
  id?: number;
  partId: number;
  type: 'in' | 'out' | 'adjust';
  qty: number; // dương; adjust = số lượng mới
  date: string;
  refType?: 'wo' | 'pm' | 'manual';
  refId?: number;
  assetId?: number;
  note?: string;
}

export interface BomItem {
  id?: number;
  assetId: number;
  partId: number;
  qty: number;
  note?: string;
}

export interface Accessory {
  id?: number;
  assetId: number;
  code?: string;
  name: string;
  unit: string;
  qtyDoc: number;
  qtyActual: number;
  condition?: string;
  location?: string;
  notes?: string;
  checkedAt?: string;
}

export interface Inspection {
  id?: number;
  assetId: number;
  date: string;
  nextDate: string;
  org?: string;
  certNo?: string;
  result: 'pass' | 'fail';
  notes?: string;
  photoIds?: number[];
}

export interface Person {
  id?: number;
  name: string;
  position?: string;
  certNo?: string; // chứng chỉ huấn luyện ATLĐ
  certGroup?: string;
  certExpiry?: string;
  notes?: string;
}

export interface OeeRecord {
  id?: number;
  lineId: number;
  date: string;
  shift: string;
  plannedMin: number;
  downtimeMin: number;
  idealCycleSec: number;
  total: number;
  good: number;
  notes?: string;
}

export interface StoredFile {
  id?: number;
  ownerType: 'asset' | 'wo' | 'pm' | 'inspection' | 'doc';
  ownerId: number;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

export interface Setting { key: string; value: any }

class EamDB extends Dexie {
  assets!: Table<Asset, number>;
  quality!: Table<QualityChange, number>;
  pmPlans!: Table<PmPlan, number>;
  pmRecords!: Table<PmRecord, number>;
  workOrders!: Table<WorkOrder, number>;
  parts!: Table<Part, number>;
  stockTx!: Table<StockTx, number>;
  bom!: Table<BomItem, number>;
  accessories!: Table<Accessory, number>;
  inspections!: Table<Inspection, number>;
  people!: Table<Person, number>;
  oee!: Table<OeeRecord, number>;
  files!: Table<StoredFile, number>;
  settings!: Table<Setting, string>;

  constructor() {
    super('eam');
    this.version(1).stores({
      assets: '++id, level, parentId, &code, status, strict, qualityLevel',
      quality: '++id, assetId, date',
      pmPlans: '++id, assetId, active',
      pmRecords: '++id, planId, assetId, date',
      workOrders: '++id, &code, assetId, status, reportedAt',
      parts: '++id, &code, critical',
      stockTx: '++id, partId, date, refType, refId',
      bom: '++id, assetId, partId',
      accessories: '++id, assetId',
      inspections: '++id, assetId, nextDate',
      people: '++id, name',
      oee: '++id, lineId, date',
      files: '++id, [ownerType+ownerId]',
      settings: 'key'
    });
  }
}

export const db = new EamDB();

export const ALL_TABLES = [
  'assets', 'quality', 'pmPlans', 'pmRecords', 'workOrders', 'parts', 'stockTx', 'bom',
  'accessories', 'inspections', 'people', 'oee', 'files', 'settings'
] as const;

// ---------- Settings ----------
export interface QualityDef { level: number; name: string; desc: string; color: string }

export const DEFAULT_QUALITY: QualityDef[] = [
  { level: 1, name: 'Cấp 1', desc: 'Mới, chưa qua sử dụng', color: '#22c55e' },
  { level: 2, name: 'Cấp 2', desc: 'Đã qua sử dụng, còn tốt, sử dụng bình thường', color: '#84cc16' },
  { level: 3, name: 'Cấp 3', desc: 'Cần sửa chữa vừa', color: '#eab308' },
  { level: 4, name: 'Cấp 4', desc: 'Cần sửa chữa lớn', color: '#f97316' },
  { level: 5, name: 'Cấp 5', desc: 'Hỏng, không sửa chữa được, chờ thanh lý', color: '#ef4444' }
];

export const DEFAULT_FAILURE_TYPES = ['Điện', 'Cơ khí', 'Thủy lực / Khí nén', 'PLC / Điều khiển', 'Biến tần / Servo', 'Nhiệt / Gia nhiệt', 'Vận hành sai', 'Khác'];

export const DEFAULT_STRICT_GROUPS = [
  'Nồi hơi / Lò hơi',
  'Bình chịu áp lực (nồi lưu hóa, autoclave, bình khí nén)',
  'Hệ thống đường ống dẫn hơi, khí',
  'Máy nén khí',
  'Cầu trục / Cổng trục / Palăng',
  'Thang máy / Vận thăng',
  'Xe nâng hàng',
  'Hệ thống lạnh',
  'Tời, trục tải',
  'Khác'
];

export interface AppSettings {
  quality: QualityDef[];
  failureTypes: string[];
  strictGroups: string[];
  categories: string[];
  groups: string[];
  origins: string[];
  sources: string[];
  hoursPerDay: number;
  autoLockMin: number;
  warnDays: number[]; // cảnh báo kiểm định
  dueSoonDays: number; // PM sắp đến hạn
  lastBackup?: string;
  pinHash?: string;
  pinSalt?: string;
  recoveryHash?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  quality: DEFAULT_QUALITY,
  failureTypes: DEFAULT_FAILURE_TYPES,
  strictGroups: DEFAULT_STRICT_GROUPS,
  categories: [
    'Máy luyện kín (Banbury/Kneader)', 'Máy luyện hở 2 trục', 'Máy cán tráng', 'Máy đùn cao su', 'Máy ép lưu hóa', 'Nồi lưu hóa (autoclave)',
    'Máy tiện', 'Máy phay', 'Máy khoan', 'Máy mài', 'Máy CNC', 'Máy hàn', 'Máy dập / ép thủy lực',
    'Máy nén khí', 'Lò hơi', 'Lò nhiệt / lò sấy', 'Cầu trục / Palăng', 'Xe nâng',
    'Trạm biến áp / Tủ điện', 'Máy phát điện', 'Tủ điều khiển PLC', 'Thiết bị đo kiểm', 'Khác'
  ],
  groups: ['Thiết bị công nghệ cao su', 'Máy công cụ cơ khí', 'Thiết bị áp lực, nhiệt', 'Thiết bị nâng hạ, vận chuyển', 'Thiết bị điện, động lực', 'Thiết bị tự động hóa, điều khiển', 'Thiết bị đo lường, thử nghiệm', 'Thiết bị phụ trợ'],
  origins: ['Việt Nam', 'Nhật Bản', 'Đức', 'Hàn Quốc', 'Trung Quốc', 'Đài Loan', 'Mỹ', 'Ý', 'Pháp', 'Anh', 'Thụy Sĩ', 'Áo', 'Nga', 'Liên Xô (cũ)', 'Tiệp Khắc / Séc', 'Ba Lan', 'Ấn Độ', 'Thái Lan', 'Singapore', 'Khác'],
  sources: ['Mua mới', 'Mua đã qua sử dụng', 'Đầu tư theo dự án', 'Điều chuyển nội bộ', 'Được cấp / viện trợ', 'Tự chế tạo / cải tiến', 'Khác'],
  hoursPerDay: 16,
  autoLockMin: 5,
  warnDays: [30, 15, 7],
  dueSoonDays: 7
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.settings.toArray();
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s as AppSettings;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  await db.settings.put({ key, value });
}

export const now = () => new Date().toISOString();
export const today = () => {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};

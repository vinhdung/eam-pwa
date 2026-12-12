import { db, ALL_TABLES, setSetting, now, today } from '../db';
import { shareOrDownload } from './util';

const SECRET_KEYS = new Set(['pinHash', 'pinSalt', 'recoveryHash']);

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(b);
  });
}
async function dataUrlToBlob(u: string): Promise<Blob> {
  return (await fetch(u)).blob();
}

export async function exportBackup(includeFiles = true) {
  const tables: Record<string, any[]> = {};
  for (const t of ALL_TABLES) {
    if (t === 'files' && !includeFiles) continue;
    let rows = await (db as any)[t].toArray();
    if (t === 'settings') rows = rows.filter((r: any) => !SECRET_KEYS.has(r.key));
    if (t === 'files') rows = await Promise.all(rows.map(async (f: any) => ({ ...f, blob: await blobToDataUrl(f.blob) })));
    tables[t] = rows;
  }
  const payload = { app: 'eam-pwa', format: 1, exportedAt: now(), includeFiles, tables };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  await shareOrDownload(blob, `saoluu-thietbi-${today()}${includeFiles ? '' : '-khonganh'}.json`);
  await setSetting('lastBackup', today());
  return blob.size;
}

export async function restoreBackup(file: File) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'eam-pwa' || !data.tables) throw new Error('Tệp không phải bản sao lưu của app này');
  const secrets = (await db.settings.toArray()).filter((r) => SECRET_KEYS.has(r.key));
  const files = data.tables.files ? await Promise.all(data.tables.files.map(async (f: any) => ({ ...f, blob: await dataUrlToBlob(f.blob) }))) : null;
  await db.transaction('rw', ALL_TABLES.map((t) => (db as any)[t]), async () => {
    for (const t of ALL_TABLES) {
      if (t === 'files' && !files) continue;
      await (db as any)[t].clear();
      const rows = t === 'files' ? files : (data.tables[t] || []).filter((r: any) => !(t === 'settings' && SECRET_KEYS.has(r.key)));
      if (rows?.length) await (db as any)[t].bulkAdd(rows);
    }
    if (secrets.length) await db.settings.bulkPut(secrets);
  });
  return { exportedAt: data.exportedAt as string };
}

export async function storageInfo() {
  try {
    const e = await navigator.storage?.estimate?.();
    const persisted = await navigator.storage?.persisted?.();
    return { usage: e?.usage || 0, quota: e?.quota || 0, persisted: !!persisted };
  } catch {
    return { usage: 0, quota: 0, persisted: false };
  }
}

export async function wipeAll() {
  const secrets = (await db.settings.toArray()).filter((r) => SECRET_KEYS.has(r.key));
  await db.transaction('rw', ALL_TABLES.map((t) => (db as any)[t]), async () => {
    for (const t of ALL_TABLES) await (db as any)[t].clear();
    if (secrets.length) await db.settings.bulkPut(secrets);
  });
}

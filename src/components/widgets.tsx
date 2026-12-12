import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import jsQR from 'jsqr';
import { db, setSetting, LEVEL_NAMES, type StoredFile, type PartUse, type Level } from '../db';
import { buildPathMap, fmtSize, saveFile, shareOrDownload } from '../lib/util';
import { Sheet, SearchBox, Row, Empty } from './ui';

// ---------- Files / photos ----------
function FileThumb({ f, onDelete }: { f: StoredFile; onDelete?: () => void }) {
  const url = useMemo(() => URL.createObjectURL(f.blob), [f]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const isImg = f.mime.startsWith('image/');
  return (
    <div className="thumb">
      {isImg ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={f.name} />
        </a>
      ) : (
        <button className="doc" onClick={() => shareOrDownload(f.blob, f.name)}>
          <span className="doc-icon">📄</span>
          <span className="doc-name">{f.name}</span>
          <span className="doc-size">{fmtSize(f.size)}</span>
        </button>
      )}
      {onDelete && (
        <button className="thumb-del" onClick={onDelete}>
          ✕
        </button>
      )}
    </div>
  );
}

/** Danh sách tệp gắn với một đối tượng (ownerType + ownerId). Nếu ids được truyền thì chỉ hiển thị các id đó. */
export function Files({ ownerType, ownerId, ids, onIds, accept = 'image/*', label = 'Thêm ảnh', capture, readOnly }: {
  ownerType: StoredFile['ownerType'];
  ownerId?: number;
  ids?: number[];
  onIds?: (ids: number[]) => void;
  accept?: string;
  label?: string;
  capture?: boolean;
  readOnly?: boolean;
}) {
  const files = useLiveQuery(async () => {
    if (ids) return (await db.files.bulkGet(ids)).filter(Boolean) as StoredFile[];
    if (ownerId == null) return [];
    return db.files.where('[ownerType+ownerId]').equals([ownerType, ownerId]).toArray();
  }, [ownerType, ownerId, JSON.stringify(ids)]) || [];
  const input = useRef<HTMLInputElement>(null);
  const add = async (list: FileList | null) => {
    if (!list) return;
    const newIds: number[] = [];
    for (const f of Array.from(list)) newIds.push(await saveFile(ownerType, ownerId ?? 0, f));
    if (onIds) onIds([...(ids || []), ...newIds]);
  };
  const del = async (id: number) => {
    if (!confirm('Xóa tệp này?')) return;
    await db.files.delete(id);
    if (onIds) onIds((ids || []).filter((x) => x !== id));
  };
  return (
    <div className="files">
      {files.map((f) => (
        <FileThumb key={f.id} f={f} onDelete={readOnly ? undefined : () => del(f.id!)} />
      ))}
      {!readOnly && (
        <>
          <button className="thumb add" onClick={() => input.current?.click()} type="button">
            <span>＋</span>
            <small>{label}</small>
          </button>
          <input
            ref={input}
            type="file"
            accept={accept}
            multiple
            hidden
            {...(capture ? { capture: 'environment' } : {})}
            onChange={(e) => {
              add(e.target.files);
              e.target.value = '';
            }}
          />
        </>
      )}
    </div>
  );
}

// ---------- Asset picker ----------
export function AssetSelect({ value, onChange, levels, placeholder, exclude }: { value?: number | null; onChange: (id: number | null) => void; levels?: Level[]; placeholder?: string; exclude?: number }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const assets = useLiveQuery(() => db.assets.toArray(), []) || [];
  const { pathOf } = useMemo(() => buildPathMap(assets), [assets]);
  const sel = assets.find((a) => a.id === value);
  const list = assets
    .filter((a) => (!levels || levels.includes(a.level)) && a.id !== exclude)
    .filter((a) => !q || (a.code + ' ' + a.name).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => pathOf(a.id).localeCompare(pathOf(b.id), 'vi'));
  return (
    <>
      <button type="button" className="select-btn" onClick={() => setOpen(true)}>
        {sel ? `${sel.code} · ${sel.name}` : <span className="muted">{placeholder || 'Chọn…'}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Chọn">
        <SearchBox value={q} onChange={setQ} placeholder="Mã hoặc tên" />
        <div className="group">
          {placeholder && (
            <Row title={<span className="muted">{placeholder}</span>} onClick={() => { onChange(null); setOpen(false); }} chevron={false} />
          )}
          {list.slice(0, 300).map((a) => (
            <Row
              key={a.id}
              title={`${a.code} · ${a.name}`}
              sub={`${LEVEL_NAMES[a.level]} — ${pathOf(a.parentId) || 'Gốc'}`}
              onClick={() => { onChange(a.id!); setOpen(false); }}
              chevron={false}
            />
          ))}
          {!list.length && <Empty>Không có kết quả</Empty>}
        </div>
      </Sheet>
    </>
  );
}

// ---------- Part usage editor ----------
export function PartUses({ value, onChange, assetId }: { value: PartUse[]; onChange: (v: PartUse[]) => void; assetId?: number }) {
  const parts = useLiveQuery(() => db.parts.toArray(), []) || [];
  const bom = useLiveQuery(() => (assetId ? db.bom.where('assetId').equals(assetId).toArray() : Promise.resolve([] as import('../db').BomItem[])), [assetId]) || [];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const bomIds = new Set(bom.map((b) => b.partId));
  const list = parts
    .filter((p) => !q || (p.code + ' ' + p.name).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(bomIds.has(b.id!)) - Number(bomIds.has(a.id!)));
  return (
    <div>
      {value.map((u, i) => {
        const p = parts.find((x) => x.id === u.partId);
        return (
          <div className="part-use" key={i}>
            <div className="grow">
              <div>{p ? `${p.code} · ${p.name}` : 'Phụ tùng đã xóa'}</div>
              <small className="muted">
                Tồn: {p?.stock ?? 0} {p?.unit}
              </small>
            </div>
            <input
              type="number"
              inputMode="decimal"
              value={u.qty}
              onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))}
            />
            <button className="link danger" type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              Xóa
            </button>
          </div>
        );
      })}
      <button className="btn small" type="button" onClick={() => setOpen(true)}>
        ＋ Thêm phụ tùng / vật tư
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Chọn phụ tùng">
        <SearchBox value={q} onChange={setQ} />
        <div className="group">
          {list.map((p) => (
            <Row
              key={p.id}
              title={`${p.code} · ${p.name}`}
              sub={`${bomIds.has(p.id!) ? '★ Thuộc BOM thiết bị · ' : ''}Tồn ${p.stock} ${p.unit}`}
              chevron={false}
              onClick={() => {
                onChange([...value, { partId: p.id!, qty: 1 }]);
                setOpen(false);
              }}
            />
          ))}
          {!list.length && <Empty>Chưa có phụ tùng trong kho</Empty>}
        </div>
      </Sheet>
    </div>
  );
}

// ---------- Text list editor (checklist, 5 why) ----------
export function ListEditor({ value, onChange, placeholder, numbered }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; numbered?: boolean }) {
  const [txt, setTxt] = useState('');
  return (
    <div className="list-editor">
      {value.map((v, i) => (
        <div className="list-item" key={i}>
          {numbered && <span className="num">{i + 1}.</span>}
          <input value={v} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} />
          <button className="link danger" type="button" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="list-item">
        <input
          value={txt}
          placeholder={placeholder || 'Thêm mục…'}
          onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && txt.trim()) {
              e.preventDefault();
              onChange([...value, txt.trim()]);
              setTxt('');
            }
          }}
        />
        <button
          className="link"
          type="button"
          onClick={() => {
            if (txt.trim()) {
              onChange([...value, txt.trim()]);
              setTxt('');
            }
          }}
        >
          Thêm
        </button>
      </div>
    </div>
  );
}

// ---------- QR scanner ----------
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        v.setAttribute('playsinline', 'true');
        await v.play();
        const tick = () => {
          if (stopped) return;
          if (v.readyState === v.HAVE_ENOUGH_DATA) {
            const w = 640;
            const h = Math.round((v.videoHeight / v.videoWidth) * w) || 480;
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(v, 0, 0, w, h);
            const img = ctx.getImageData(0, 0, w, h);
            const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (code?.data) {
              stopped = true;
              if (navigator.vibrate) navigator.vibrate(60);
              onResult(code.data);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e: any) {
        setErr('Không mở được camera. Vào Cài đặt iPhone › Safari › Camera và cho phép, hoặc kiểm tra app đang chạy qua HTTPS.');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="scanner">
      <video ref={video} muted playsInline />
      <div className="scan-frame" />
      <div className="scan-bar">
        <span>{err || 'Đưa tem QR vào khung'}</span>
        <button className="btn" onClick={onClose}>
          Đóng
        </button>
      </div>
    </div>
  );
}

// ---------- Select from editable catalog (settings list) ----------
export function CatalogSelect({ value, onChange, options, settingKey, placeholder, addLabel }: {
  value?: string;
  onChange: (v: string | undefined) => void;
  options: string[];
  settingKey: 'categories' | 'groups' | 'origins' | 'sources' | 'strictGroups' | 'failureTypes';
  placeholder?: string;
  addLabel?: string;
}) {
  const list = value && !options.includes(value) ? [...options, value] : options;
  return (
    <select
      value={value || ''}
      onChange={async (e) => {
        const v = e.target.value;
        if (v === '__add') {
          const name = prompt(addLabel || 'Thêm mục mới')?.trim();
          if (name) {
            if (!options.includes(name)) await setSetting(settingKey, [...options, name]);
            onChange(name);
          }
          return;
        }
        onChange(v || undefined);
      }}
    >
      <option value="">{placeholder || '—'}</option>
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      <option value="__add">＋ Thêm mới…</option>
    </select>
  );
}

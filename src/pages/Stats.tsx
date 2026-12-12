import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, STATUS_NAMES, type Asset } from '../db';
import { Page, Section, Row, Field, Empty, Segmented, Stat, Bars, QualityBadge, useSettings } from '../components/ui';
import { AssetSelect } from '../components/widgets';
import { AGE_BUCKETS, ageBucket, ageFrom, buildPathMap, fmtNum, opYearOf, yearOf } from '../lib/util';
import { exportSheets } from '../lib/excel';

type Dim = 'origin' | 'category' | 'group' | 'ageSx' | 'ageVh' | 'quality' | 'source';
const DIM_LABEL: Record<Dim, string> = {
  origin: 'Xuất xứ',
  category: 'Chủng loại',
  group: 'Nhóm',
  ageSx: 'Tuổi từ SX',
  ageVh: 'Năm vận hành',
  quality: 'Cấp CL',
  source: 'Tiếp nhận'
};
const NONE = 'Chưa khai báo';

export function StatsPage() {
  const nav = useNavigate();
  const s = useSettings();
  const all = useLiveQuery(() => db.assets.toArray(), []) || [];
  const [scope, setScope] = useState<number | null>(null);
  const [dim, setDim] = useState<Dim>('origin');
  const [pick, setPick] = useState<string | null>(null);
  const { pathOf } = useMemo(() => buildPathMap(all), [all]);

  const equip = useMemo(() => {
    let ids: Set<number> | null = null;
    if (scope != null) {
      ids = new Set([scope]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const a of all) if (a.parentId != null && ids.has(a.parentId) && !ids.has(a.id!)) { ids.add(a.id!); grew = true; }
      }
    }
    return all.filter((a) => a.level === 3 && a.status !== 'retired' && (!ids || ids.has(a.id!)));
  }, [all, scope]);

  const keyOf = (a: Asset, d: Dim): string => {
    switch (d) {
      case 'origin': return a.origin || NONE;
      case 'category': return a.category || NONE;
      case 'group': return a.equipGroup || NONE;
      case 'source': return a.source || NONE;
      case 'ageSx': { const v = ageBucket(ageFrom(yearOf(a.year))); return v === 'Chưa rõ' ? NONE : v; }
      case 'ageVh': { const v = ageBucket(ageFrom(opYearOf(a))); return v === 'Chưa rõ' ? NONE : v; }
      case 'quality': return a.qualityLevel ? s.quality.find((q) => q.level === a.qualityLevel)?.name || `Cấp ${a.qualityLevel}` : NONE;
    }
  };

  const groups = useMemo(() => {
    const m = new Map<string, Asset[]>();
    for (const a of equip) {
      const k = keyOf(a, dim);
      m.set(k, [...(m.get(k) || []), a]);
    }
    let order: string[];
    if (dim === 'ageSx' || dim === 'ageVh') order = [...AGE_BUCKETS.map((b) => b.label), NONE];
    else if (dim === 'quality') order = [...s.quality.map((q) => q.name), NONE];
    else order = [...m.keys()].sort((x, y) => (x === NONE ? 1 : y === NONE ? -1 : (m.get(y)!.length - m.get(x)!.length)));
    return order.filter((k) => m.has(k)).map((k) => ({ key: k, list: m.get(k)! }));
  }, [equip, dim, s.quality]);

  const ageSx = equip.map((a) => ageFrom(yearOf(a.year))).filter((x): x is number => x != null);
  const ageVh = equip.map((a) => ageFrom(opYearOf(a))).filter((x): x is number => x != null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((p, c) => p + c, 0) / xs.length : undefined);
  const old20 = ageVh.filter((x) => x > 20).length;
  const qColor = (k: string) => s.quality.find((q) => q.name === k)?.color;
  const picked = groups.find((g) => g.key === pick);

  const doExport = () => {
    const dims: Dim[] = ['group', 'category', 'origin', 'source', 'ageSx', 'ageVh', 'quality'];
    exportSheets('co-cau-thiet-bi', [
      {
        name: 'Danh sách',
        rows: equip.map((a) => ({
          'Mã': a.code,
          'Tên': a.name,
          'Thuộc': pathOf(a.parentId),
          'Nhóm': a.equipGroup || '',
          'Chủng loại': a.category || '',
          'Xuất xứ': a.origin || '',
          'Hãng': a.manufacturer || '',
          'Model': a.model || '',
          'Hình thức tiếp nhận': a.source || '',
          'Năm SX': yearOf(a.year) ?? '',
          'Năm vận hành': opYearOf(a) ?? '',
          'Tuổi từ SX (năm)': ageFrom(yearOf(a.year)) ?? '',
          'Số năm vận hành': ageFrom(opYearOf(a)) ?? '',
          'Cấp chất lượng': a.qualityLevel ?? '',
          'Trạng thái': STATUS_NAMES[a.status]
        }))
      },
      ...dims.map((d) => {
        const m = new Map<string, number>();
        for (const a of equip) m.set(keyOf(a, d), (m.get(keyOf(a, d)) || 0) + 1);
        return {
          name: 'Theo ' + DIM_LABEL[d],
          rows: [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ [DIM_LABEL[d]]: k, 'Số thiết bị': n, 'Tỷ lệ (%)': Number(((n / Math.max(1, equip.length)) * 100).toFixed(1)) }))
        };
      })
    ]);
  };

  return (
    <Page title="Cơ cấu thiết bị" back right={<button className="link" onClick={doExport}>Xuất</button>}>
      <div className="group" style={{ marginBottom: 12 }}>
        <Field label="Phạm vi">
          <AssetSelect value={scope} onChange={(v) => { setScope(v); setPick(null); }} levels={[1, 2]} placeholder="Toàn nhà máy" />
        </Field>
      </div>
      <div className="stats">
        <Stat label="Thiết bị (không tính thanh lý)" value={equip.length} />
        <Stat label="Tuổi TB bình quân từ SX" value={avg(ageSx) != null ? fmtNum(avg(ageSx), 1) : '–'} sub="năm" color="var(--orange)" />
        <Stat label="Số năm vận hành bình quân" value={avg(ageVh) != null ? fmtNum(avg(ageVh), 1) : '–'} sub="năm" color="var(--purple)" />
        <Stat label="Vận hành trên 20 năm" value={old20} sub={equip.length ? `${fmtNum((old20 / equip.length) * 100, 0)}% số thiết bị` : ''} color="var(--red)" />
      </div>
      <Segmented value={dim} onChange={(v) => { setDim(v); setPick(null); }} options={(Object.keys(DIM_LABEL) as Dim[]).map((d) => ({ value: d, label: DIM_LABEL[d] }))} />
      <Section title={`Theo ${DIM_LABEL[dim].toLowerCase()}`} footer="Bấm vào một dòng để xem danh sách thiết bị.">
        {groups.length ? (
          <>
            <Bars data={groups.map((g) => ({ label: g.key, value: g.list.length, color: dim === 'quality' ? qColor(g.key) : g.key === NONE ? 'var(--muted)' : undefined }))} />
            {groups.map((g) => (
              <Row key={g.key} title={g.key} value={`${g.list.length} · ${fmtNum((g.list.length / Math.max(1, equip.length)) * 100, 0)}%`} onClick={() => setPick(pick === g.key ? null : g.key)} chevron={false} left={<span>{pick === g.key ? '▾' : '▸'}</span>} />
            ))}
          </>
        ) : (
          <Empty>Chưa có thiết bị</Empty>
        )}
      </Section>
      {picked && (
        <Section title={`${picked.key} (${picked.list.length})`}>
          {picked.list
            .sort((x, y) => x.code.localeCompare(y.code, 'vi', { numeric: true }))
            .map((a) => (
              <Row
                key={a.id}
                title={`${a.code} · ${a.name}`}
                sub={
                  <>
                    {[a.category, a.origin, a.year && `SX ${a.year}`, opYearOf(a) && `VH ${opYearOf(a)}`].filter(Boolean).join(' · ') || pathOf(a.parentId)} <QualityBadge level={a.qualityLevel} />
                  </>
                }
                onClick={() => nav(`/assets/${a.id}`)}
              />
            ))}
        </Section>
      )}
    </Page>
  );
}

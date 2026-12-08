import { DataFrame, FieldType, createDataFrame } from '@grafana/data';
import { ApiRow, QueryFormat } from './types';

/** API units -> Grafana unit ids, so axes and tooltips format nicely. */
export const GRAFANA_UNIT: Record<string, string> = {
  min: 'm',
  mm: 'lengthmm',
  '°C': 'celsius',
  '%': 'percent',
  tokens: 'short',
  prompts: 'short',
  events: 'short',
  score: 'short',
  wmo: 'none',
};

export function toLongFrame(rows: ApiRow[], refId: string): DataFrame {
  return createDataFrame({
    refId,
    name: 'digital-day',
    fields: [
      { name: 'Time', type: FieldType.time, values: rows.map((r) => r.time) },
      { name: 'source', type: FieldType.string, values: rows.map((r) => r.source) },
      { name: 'category', type: FieldType.string, values: rows.map((r) => r.category) },
      { name: 'value', type: FieldType.number, values: rows.map((r) => r.value) },
      { name: 'unit', type: FieldType.string, values: rows.map((r) => r.unit) },
    ],
  });
}

export function toTimeSeriesFrames(rows: ApiRow[], refId: string): DataFrame[] {
  const groups = new Map<string, ApiRow[]>();
  for (const r of rows) {
    const key = `${r.source}\u0000${r.category}`;
    const list = groups.get(key);
    if (list) {
      list.push(r);
    } else {
      groups.set(key, [r]);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, list]) => {
      const { source, category, unit } = list[0];
      return createDataFrame({
        refId,
        name: `${source} · ${category}`,
        fields: [
          { name: 'Time', type: FieldType.time, values: list.map((r) => r.time) },
          {
            name: 'Value',
            type: FieldType.number,
            values: list.map((r) => r.value),
            labels: { source, category },
            config: { displayNameFromDS: `${category}`, unit: GRAFANA_UNIT[unit] ?? unit },
          },
        ],
      });
    });
}

export function toSummaryFrame(rows: ApiRow[], refId: string): DataFrame {
  const totals = new Map<string, { source: string; category: string; total: number; unit: string }>();
  for (const r of rows) {
    const key = `${r.source}\u0000${r.category}`;
    const t = totals.get(key) ?? { source: r.source, category: r.category, total: 0, unit: r.unit };
    t.total += r.value;
    totals.set(key, t);
  }
  const list = [...totals.values()].sort((a, b) => b.total - a.total);
  return createDataFrame({
    refId,
    name: 'summary',
    fields: [
      { name: 'source', type: FieldType.string, values: list.map((t) => t.source) },
      { name: 'category', type: FieldType.string, values: list.map((t) => t.category) },
      { name: 'total', type: FieldType.number, values: list.map((t) => Math.round(t.total * 100) / 100) },
      { name: 'unit', type: FieldType.string, values: list.map((t) => t.unit) },
    ],
  });
}

export function toFrames(rows: ApiRow[], refId: string, format: QueryFormat): DataFrame[] {
  switch (format) {
    case 'timeseries':
      return toTimeSeriesFrames(rows, refId);
    case 'summary':
      return [toSummaryFrame(rows, refId)];
    default:
      return [toLongFrame(rows, refId)];
  }
}

/** Build the API query string; kept pure so it can be unit tested. */
export function buildParams(p: {
  from: number;
  to: number;
  sources: string[];
  category?: string;
  agg: string;
  tzOffsetMinutes: number;
}): string {
  const q = new URLSearchParams({
    from: String(p.from),
    to: String(p.to),
    agg: p.agg,
    tzOffsetMinutes: String(p.tzOffsetMinutes),
  });
  if (p.sources.length) {
    q.set('source', p.sources.join(','));
  }
  const cat = (p.category ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
    .join(',');
  if (cat) {
    q.set('category', cat);
  }
  return q.toString();
}

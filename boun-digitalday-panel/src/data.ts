import { DataFrame, FieldType } from '@grafana/data';
import { Cell, DDEvent, Grid, GridMode, Layer } from './types';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOUR = 3600_000;

/**
 * Turn whatever frames the panel receives into DDEvents.
 *
 * Works with the Digital Day data source "long" format (Time | source | category | value | unit),
 * and also with any ordinary time series: then the frame name (or refId) is used as the source
 * and each numeric field becomes a category.
 */
export function framesToEvents(frames: DataFrame[]): DDEvent[] {
  const out: DDEvent[] = [];
  for (const frame of frames) {
    const time = frame.fields.find((f) => f.type === FieldType.time);
    if (!time) {
      continue;
    }
    const source = frame.fields.find((f) => f.name === 'source');
    const category = frame.fields.find((f) => f.name === 'category');
    const unit = frame.fields.find((f) => f.name === 'unit');
    const value = frame.fields.find((f) => f.name === 'value' && f.type === FieldType.number);
    if (source && value) {
      for (let i = 0; i < frame.length; i++) {
        const v = value.values[i];
        if (v == null || Number.isNaN(v)) {
          continue;
        }
        out.push({
          time: time.values[i],
          source: String(source.values[i]),
          category: category ? String(category.values[i]) : '',
          value: Number(v),
          unit: unit ? String(unit.values[i]) : '',
        });
      }
      continue;
    }
    const fallbackSource = frame.fields.find((f) => f.labels?.source)?.labels?.source ?? frame.name ?? frame.refId ?? 'series';
    for (const f of frame.fields) {
      if (f.type !== FieldType.number) {
        continue;
      }
      for (let i = 0; i < frame.length; i++) {
        const v = f.values[i];
        if (v == null || Number.isNaN(v)) {
          continue;
        }
        out.push({
          time: time.values[i],
          source: f.labels?.source ?? fallbackSource,
          category: f.labels?.category ?? f.config.displayNameFromDS ?? f.name,
          value: Number(v),
          unit: f.config.unit ?? '',
        });
      }
    }
  }
  return out;
}

/** Calendar parts of a timestamp in the dashboard timezone ('utc' or browser local). */
export function parts(ms: number, utc: boolean) {
  const d = new Date(ms);
  return utc
    ? { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), wd: (d.getUTCDay() + 6) % 7, hour: d.getUTCHours() }
    : { y: d.getFullYear(), m: d.getMonth(), day: d.getDate(), wd: (d.getDay() + 6) % 7, hour: d.getHours() };
}

export function dayKey(ms: number, utc: boolean): string {
  const p = parts(ms, utc);
  return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function emptyCell(row: number, hour: number): Cell {
  return {
    row,
    hour,
    samples: 0,
    screen: 0,
    github: 0,
    ai: 0,
    aiTokens: 0,
    classMinutes: 0,
    classes: [],
    rainMm: 0,
    apps: {},
    repos: {},
  };
}

function add(map: Record<string, number>, key: string, v: number) {
  map[key] = (map[key] ?? 0) + v;
}

/**
 * Fold events into a rows x 24 grid.
 *  - days mode: one row per calendar day in the time range
 *  - week mode: one row per weekday; amounts are averaged per day so a 4-week range and a
 *    1-week range are on the same scale ("an average Tuesday at 14:00")
 */
export function buildGrid(events: DDEvent[], mode: GridMode, range: { from: number; to: number }, utc: boolean): Grid {
  const rowLabels: string[] = [];
  const rowIndex = new Map<string, number>();
  const daysPerRow: number[] = [];

  if (mode === 'week') {
    WEEKDAYS.forEach((d, i) => {
      rowLabels.push(d);
      daysPerRow.push(0);
      rowIndex.set(String(i), i);
    });
    // count how many of each weekday the range covers, for averaging
    const seen = new Set<string>();
    for (let t = range.from; t <= range.to; t += HOUR) {
      const k = dayKey(t, utc);
      if (!seen.has(k)) {
        seen.add(k);
        daysPerRow[parts(t, utc).wd]++;
      }
    }
  } else {
    for (let t = range.from; t <= range.to; t += HOUR) {
      const k = dayKey(t, utc);
      if (!rowIndex.has(k)) {
        const p = parts(t, utc);
        rowIndex.set(k, rowLabels.length);
        rowLabels.push(`${WEEKDAYS[p.wd]} ${String(p.day).padStart(2, '0')}.${String(p.m + 1).padStart(2, '0')}`);
        daysPerRow.push(1);
      }
    }
  }

  const cells: Cell[][] = rowLabels.map((_, r) => Array.from({ length: 24 }, (__, h) => emptyCell(r, h)));
  const temps: number[][][] = rowLabels.map(() => Array.from({ length: 24 }, () => []));
  const moods: number[][] = rowLabels.map(() => []);

  for (const e of events) {
    if (e.time < range.from || e.time > range.to) {
      continue;
    }
    const p = parts(e.time, utc);
    const row = mode === 'week' ? p.wd : rowIndex.get(dayKey(e.time, utc));
    if (row === undefined) {
      continue;
    }
    const c = cells[row][p.hour];
    if (mode === 'days') {
      c.time = e.time - (e.time % HOUR);
    }
    switch (e.source) {
      case 'screen':
        c.screen += e.value;
        add(c.apps, e.category, e.value);
        break;
      case 'github':
        c.github += e.value;
        add(c.repos, e.category, e.value);
        break;
      case 'ai':
        c.ai += e.value;
        break;
      case 'ai_tokens':
        c.aiTokens += e.value;
        break;
      case 'schedule':
        c.classMinutes += e.value;
        if (!c.classes.includes(e.category)) {
          c.classes.push(e.category);
        }
        break;
      case 'weather':
        if (e.category === 'precipitation') {
          c.rainMm += e.value;
        } else if (e.category === 'temperature') {
          temps[row][p.hour].push(e.value);
        }
        break;
      case 'mood':
        moods[row].push(e.value);
        break;
    }
  }

  const max: Record<Layer, number> = { combined: 0, screen: 0, github: 0, ai: 0, ai_tokens: 0 };
  cells.forEach((rowCells, r) => {
    const n = Math.max(1, daysPerRow[r]);
    for (const c of rowCells) {
      c.samples = n;
      if (n > 1) {
        c.screen /= n;
        c.github /= n;
        c.ai /= n;
        c.aiTokens /= n;
        c.classMinutes /= n;
        c.rainMm /= n;
        for (const k of Object.keys(c.apps)) {
          c.apps[k] /= n;
        }
        for (const k of Object.keys(c.repos)) {
          c.repos[k] /= n;
        }
      }
      const t = temps[r][c.hour];
      c.temperature = t.length ? t.reduce((a, b) => a + b, 0) / t.length : undefined;
      max.screen = Math.max(max.screen, c.screen);
      max.github = Math.max(max.github, c.github);
      max.ai = Math.max(max.ai, c.ai);
      max.ai_tokens = Math.max(max.ai_tokens, c.aiTokens);
    }
  });
  max.combined = 1;
  const rowMood = moods.map((m) => (m.length ? m.reduce((a, b) => a + b, 0) / m.length : undefined));
  return { mode, rowLabels, rowMood, cells, max };
}

/** 0..1 intensity of a cell for the chosen layer. "combined" weighs the three activity signals equally. */
export function intensity(c: Cell, layer: Layer, max: Grid['max']): number {
  const norm = (v: number, m: number) => (m > 0 ? v / m : 0);
  switch (layer) {
    case 'screen':
      return norm(c.screen, max.screen);
    case 'github':
      return norm(c.github, max.github);
    case 'ai':
      return norm(c.ai, max.ai);
    case 'ai_tokens':
      return norm(c.aiTokens, max.ai_tokens);
    default:
      return (norm(c.screen, max.screen) + norm(c.github, max.github) + norm(c.ai, max.ai)) / 3;
  }
}

export function topEntries(map: Record<string, number>, n: number): Array<[string, number]> {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

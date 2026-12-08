/**
 * Deterministic statistics over the student's own data.
 *
 * These numbers are the *ground truth* of the panel: the AI layer (ai.ts) is only allowed to
 * narrate them, and its output is checked against them afterwards. Every effect carries its
 * sample size and a permutation-test p-value, so a pattern seen on three days is reported as
 * "not enough data" instead of as a discovery.
 */
import { DDEvent } from './types';
import { dayKey, parts, topEntries, WEEKDAYS } from './data';

export type Confidence = 'strong' | 'weak' | 'none' | 'insufficient';

export interface Insight {
  id: string;
  title: string;
  /** Plain-language finding, numbers included. */
  text: string;
  n: number;
  /** Raw numbers behind the text (used by the AI prompt and the grounding check). */
  numbers: Record<string, number>;
  p?: number;
  confidence: Confidence;
}

export interface DayStats {
  key: string;
  wd: number;
  screenMin: number;
  rainMm: number;
  github: number;
  ai: number;
  classMin: number;
  mood?: number;
}

/** Small, seedable PRNG so permutation tests are reproducible (same data -> same p). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function pearson(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) {
    return 0;
  }
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Two-sided permutation test for a difference in means between groups a and b. */
export function permutationTestMeans(a: number[], b: number[], iterations = 2000, seed = 7): number {
  if (!a.length || !b.length) {
    return 1;
  }
  const observed = Math.abs(mean(a) - mean(b));
  const all = a.concat(b);
  const rnd = mulberry32(seed);
  let extreme = 0;
  for (let i = 0; i < iterations; i++) {
    const s = shuffle(all, rnd);
    if (Math.abs(mean(s.slice(0, a.length)) - mean(s.slice(a.length))) >= observed - 1e-12) {
      extreme++;
    }
  }
  return (extreme + 1) / (iterations + 1);
}

/** Two-sided permutation test for a Pearson correlation. */
export function permutationTestCorrelation(x: number[], y: number[], iterations = 2000, seed = 11): number {
  if (x.length < 3) {
    return 1;
  }
  const observed = Math.abs(pearson(x, y));
  const rnd = mulberry32(seed);
  let extreme = 0;
  for (let i = 0; i < iterations; i++) {
    if (Math.abs(pearson(x, shuffle(y, rnd))) >= observed - 1e-12) {
      extreme++;
    }
  }
  return (extreme + 1) / (iterations + 1);
}

export function confidenceOf(p: number, nSmallest: number, minN = 5): Confidence {
  if (nSmallest < minN) {
    return 'insufficient';
  }
  return p < 0.05 ? 'strong' : p < 0.2 ? 'weak' : 'none';
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function dailyStats(events: DDEvent[], utc: boolean): DayStats[] {
  const days = new Map<string, DayStats & { moods: number[] }>();
  for (const e of events) {
    const key = dayKey(e.time, utc);
    let d = days.get(key);
    if (!d) {
      d = { key, wd: parts(e.time, utc).wd, screenMin: 0, rainMm: 0, github: 0, ai: 0, classMin: 0, moods: [] };
      days.set(key, d);
    }
    if (e.source === 'screen') {
      d.screenMin += e.value;
    } else if (e.source === 'github') {
      d.github += e.value;
    } else if (e.source === 'ai') {
      d.ai += e.value;
    } else if (e.source === 'schedule') {
      d.classMin += e.value;
    } else if (e.source === 'weather' && e.category === 'precipitation') {
      d.rainMm += e.value;
    } else if (e.source === 'mood') {
      d.moods.push(e.value);
    }
  }
  return [...days.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ moods, ...d }) => ({ ...d, mood: moods.length ? mean(moods) : undefined }));
}

interface HourRow {
  day: string;
  wd: number;
  hour: number;
  screen: number;
  github: number;
  classMin: number;
  apps: Record<string, number>;
}

function hourlyRows(events: DDEvent[], utc: boolean): Map<string, HourRow> {
  const rows = new Map<string, HourRow>();
  for (const e of events) {
    const p = parts(e.time, utc);
    const day = dayKey(e.time, utc);
    const key = `${day}|${p.hour}`;
    let r = rows.get(key);
    if (!r) {
      r = { day, wd: p.wd, hour: p.hour, screen: 0, github: 0, classMin: 0, apps: {} };
      rows.set(key, r);
    }
    if (e.source === 'screen') {
      r.screen += e.value;
      r.apps[e.category] = (r.apps[e.category] ?? 0) + e.value;
    } else if (e.source === 'github') {
      r.github += e.value;
    } else if (e.source === 'schedule') {
      r.classMin += e.value;
    }
  }
  return rows;
}

function sumApps(rows: HourRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.apps)) {
      out[k] = (out[k] ?? 0) + v;
    }
  }
  return out;
}

export function computeInsights(events: DDEvent[], utc: boolean, rainyThresholdMm = 1): Insight[] {
  const insights: Insight[] = [];
  const days = dailyStats(events, utc).filter((d) => d.screenMin > 0);
  const hasWeather = events.some((e) => e.source === 'weather');

  // 1. Rainy vs dry days -> screen time
  if (hasWeather && days.length) {
    const wet = days.filter((d) => d.rainMm >= rainyThresholdMm).map((d) => d.screenMin / 60);
    const dry = days.filter((d) => d.rainMm < rainyThresholdMm).map((d) => d.screenMin / 60);
    const p = permutationTestMeans(wet, dry);
    const diffPct = mean(dry) ? ((mean(wet) - mean(dry)) / mean(dry)) * 100 : 0;
    insights.push({
      id: 'rain_screen',
      title: 'Rain and screen time',
      text: `On rainy days (≥${rainyThresholdMm} mm, n=${wet.length}) screen time averaged ${r1(mean(wet))} h vs ${r1(
        mean(dry)
      )} h on dry days (n=${dry.length}): ${diffPct >= 0 ? '+' : ''}${Math.round(diffPct)}%.`,
      n: wet.length + dry.length,
      numbers: {
        rainy_days: wet.length,
        dry_days: dry.length,
        rainy_screen_h: r1(mean(wet)),
        dry_screen_h: r1(mean(dry)),
        diff_pct: Math.round(diffPct),
      },
      p: r2(p),
      confidence: confidenceOf(p, Math.min(wet.length, dry.length), 3),
    });
  }

  // 2. Screen time vs mood (same day)
  const moodDays = days.filter((d) => d.mood !== undefined);
  if (moodDays.length) {
    const x = moodDays.map((d) => d.screenMin / 60);
    const y = moodDays.map((d) => d.mood as number);
    const r = pearson(x, y);
    const p = permutationTestCorrelation(x, y);
    insights.push({
      id: 'screen_mood',
      title: 'Screen time and mood',
      text: `Across ${moodDays.length} days with a mood entry, daily screen hours and mood correlate at r=${r2(r)}.`,
      n: moodDays.length,
      numbers: { mood_days: moodDays.length, r: r2(r) },
      p: r2(p),
      confidence: confidenceOf(p, moodDays.length, 7),
    });
  }

  const hours = [...hourlyRows(events, utc).values()];
  const daytime = hours.filter((h) => h.wd < 5 && h.hour >= 9 && h.hour < 18);
  const inClass = daytime.filter((h) => h.classMin >= 30);
  const free = daytime.filter((h) => h.classMin < 30);

  // 3. Class hours vs free weekday hours
  if (inClass.length) {
    const a = inClass.map((h) => h.screen);
    const b = free.map((h) => h.screen);
    const p = permutationTestMeans(a, b);
    const top = topEntries(sumApps(inClass), 1)[0];
    insights.push({
      id: 'class_focus',
      title: 'Screens during class',
      text: `During class hours you used screens ${r1(mean(a))} min/hour vs ${r1(mean(b))} min/hour in free weekday hours${
        top ? `; most used app in class: ${top[0]}` : ''
      }.`,
      n: a.length + b.length,
      numbers: { class_hours: a.length, free_hours: b.length, class_min_per_h: r1(mean(a)), free_min_per_h: r1(mean(b)) },
      p: r2(p),
      confidence: confidenceOf(p, Math.min(a.length, b.length)),
    });
  }

  // 4. Gaps between classes on the same day
  const byDay = new Map<string, HourRow[]>();
  for (const h of daytime) {
    byDay.set(h.day, [...(byDay.get(h.day) ?? []), h]);
  }
  const gaps: HourRow[] = [];
  for (const list of byDay.values()) {
    const classHours = list.filter((h) => h.classMin >= 30).map((h) => h.hour);
    if (classHours.length < 2) {
      continue;
    }
    const first = Math.min(...classHours);
    const last = Math.max(...classHours);
    gaps.push(...list.filter((h) => h.hour > first && h.hour < last && h.classMin < 30));
  }
  // also count gap hours with no recorded activity at all
  const gapCount = (() => {
    let n = 0;
    for (const list of byDay.values()) {
      const classHours = list.filter((h) => h.classMin >= 30).map((h) => h.hour);
      if (classHours.length < 2) {
        continue;
      }
      const set = new Set(classHours);
      for (let hr = Math.min(...classHours) + 1; hr < Math.max(...classHours); hr++) {
        if (!set.has(hr)) {
          n++;
        }
      }
    }
    return n;
  })();
  if (gapCount > 0) {
    const top = topEntries(sumApps(gaps), 2);
    const screenSum = gaps.reduce((a, h) => a + h.screen, 0);
    const gh = gaps.reduce((a, h) => a + h.github, 0);
    insights.push({
      id: 'free_gaps',
      title: 'Gaps between classes',
      text: `You had ${gapCount} free hours between classes; in them you averaged ${r1(screenSum / gapCount)} screen min/hour${
        top.length ? ` (mostly ${top.map(([k]) => k).join(', ')})` : ''
      } and made ${gh} GitHub contributions.`,
      n: gapCount,
      numbers: { gap_hours: gapCount, gap_screen_min_per_h: r1(screenSum / gapCount), gap_github: gh },
      confidence: gapCount >= 5 ? 'weak' : 'insufficient',
    });
  }

  // 5. When do you code / ask AI?
  const ghByHour = new Array(24).fill(0);
  hours.forEach((h) => (ghByHour[h.hour] += h.github));
  const ghTotal = ghByHour.reduce((a, b) => a + b, 0);
  const aiByWd = new Array(7).fill(0);
  for (const e of events) {
    if (e.source === 'ai') {
      aiByWd[parts(e.time, utc).wd] += e.value;
    }
  }
  const aiTotal = aiByWd.reduce((a, b) => a + b, 0);
  if (ghTotal || aiTotal) {
    const peakHour = ghByHour.indexOf(Math.max(...ghByHour));
    const peakWd = aiByWd.indexOf(Math.max(...aiByWd));
    const parts2: string[] = [];
    const numbers: Record<string, number> = {};
    if (ghTotal) {
      const share = Math.round((ghByHour[peakHour] / ghTotal) * 100);
      parts2.push(`GitHub activity peaks at ${peakHour}:00 (${share}% of ${ghTotal} contributions)`);
      Object.assign(numbers, { github_peak_hour: peakHour, github_peak_share_pct: share, github_total: ghTotal });
    }
    if (aiTotal) {
      const share = Math.round((aiByWd[peakWd] / aiTotal) * 100);
      parts2.push(`AI prompts peak on ${WEEKDAYS[peakWd]} (${share}% of ${aiTotal} prompts)`);
      Object.assign(numbers, { ai_peak_share_pct: share, ai_total: aiTotal });
    }
    insights.push({
      id: 'rhythm',
      title: 'Weekly rhythm',
      text: parts2.join('; ') + '.',
      n: ghTotal + aiTotal,
      numbers,
      confidence: 'weak',
    });
  }

  return insights;
}

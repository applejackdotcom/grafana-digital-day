import { computeInsights, mulberry32, pearson, permutationTestCorrelation, permutationTestMeans } from '../stats';
import { DDEvent } from '../types';

const H = 3600_000;
const DAY = 24 * H;
const START = Date.UTC(2026, 9, 5); // a Monday

/** 42 days of synthetic data; rainy days get `rainEffect` x screen time. */
function synthetic(rainEffect: number, seed = 1): DDEvent[] {
  const rnd = mulberry32(seed);
  const out: DDEvent[] = [];
  for (let d = 0; d < 42; d++) {
    const rainy = rnd() < 0.4;
    for (let h = 9; h < 23; h++) {
      const t = START + d * DAY + h * H;
      out.push({ time: t, source: 'weather', category: 'precipitation', value: rainy ? 0.5 : 0, unit: 'mm' });
      out.push({ time: t, source: 'screen', category: 'Code', value: (10 + rnd() * 30) * (rainy ? rainEffect : 1), unit: 'min' });
    }
  }
  return out;
}

describe('basic statistics', () => {
  it('pearson is 1 for a perfect line and ~0 for unrelated data', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1);
    expect(Math.abs(pearson([1, 2, 3, 4, 5, 6], [3, 1, 4, 1, 5, 9]))).toBeLessThan(0.9);
  });

  it('permutation tests are reproducible and sensible', () => {
    const a = [10, 11, 12, 13, 14, 15];
    const b = [1, 2, 3, 4, 5, 6];
    expect(permutationTestMeans(a, b)).toBeLessThan(0.01);
    expect(permutationTestMeans(a, b)).toBe(permutationTestMeans(a, b));
    expect(permutationTestMeans([1, 2, 3], [1, 2, 3])).toBe(1);
    expect(permutationTestCorrelation([1, 2], [1, 2])).toBe(1); // too small
  });
});

describe('computeInsights', () => {
  it('finds a planted rain effect', () => {
    const rain = computeInsights(synthetic(1.6), true).find((i) => i.id === 'rain_screen')!;
    expect(rain.numbers.diff_pct).toBeGreaterThan(30);
    expect(rain.confidence).toBe('strong');
  });

  it('does not invent an effect when there is none', () => {
    const rain = computeInsights(synthetic(1.0, 3), true).find((i) => i.id === 'rain_screen')!;
    expect(rain.confidence).not.toBe('strong');
  });

  it('reports class vs free hours and gaps between classes', () => {
    const events: DDEvent[] = [];
    for (let w = 0; w < 4; w++) {
      const mon = START + w * 7 * DAY;
      for (const h of [10, 14]) {
        events.push({ time: mon + h * H, source: 'schedule', category: 'MIS 233', value: 60, unit: 'min' });
        events.push({ time: mon + h * H, source: 'screen', category: 'Notion', value: 5, unit: 'min' });
      }
      for (const h of [11, 12, 13]) {
        events.push({ time: mon + h * H, source: 'screen', category: 'Instagram', value: 30, unit: 'min' });
      }
    }
    const ins = computeInsights(events, true);
    const cls = ins.find((i) => i.id === 'class_focus')!;
    expect(cls.numbers.class_min_per_h).toBe(5);
    const gaps = ins.find((i) => i.id === 'free_gaps')!;
    expect(gaps.numbers.gap_hours).toBe(12);
    expect(gaps.text).toContain('Instagram');
  });

  it('marks tiny samples as insufficient', () => {
    const events: DDEvent[] = [0, 1, 2].map((d) => ({ time: START + d * DAY + 21 * H, source: 'mood', category: 'mood', value: 3, unit: '' }));
    events.push(...[0, 1, 2].map((d) => ({ time: START + d * DAY + 12 * H, source: 'screen', category: 'X', value: 60 * (d + 1), unit: '' })));
    expect(computeInsights(events, true).find((i) => i.id === 'screen_mood')!.confidence).toBe('insufficient');
  });
});

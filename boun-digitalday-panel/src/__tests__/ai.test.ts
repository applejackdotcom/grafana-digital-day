import { buildPayload, groundingCheck, offlineSummary, systemPrompt } from '../ai';
import { Insight } from '../stats';

const insights: Insight[] = [
  {
    id: 'rain_screen',
    title: 'Rain and screen time',
    text: 'On rainy days screen time averaged 6.4 h vs 4.8 h on dry days: +33%.',
    n: 40,
    numbers: { rainy_screen_h: 6.4, dry_screen_h: 4.8, diff_pct: 33 },
    p: 0.01,
    confidence: 'strong',
  },
];
const payload = buildPayload(insights, Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1));

describe('groundingCheck', () => {
  it('accepts numbers that come from the payload', () => {
    const g = groundingCheck('- Rainy days: 6.4 h of screens, 33% more than dry days (4.8 h).', payload);
    expect(g.checked).toBe(3);
    expect(g.ungrounded).toEqual([]);
  });

  it('flags numbers the model made up', () => {
    const g = groundingCheck('- You spend 47% more time on Instagram, about 12.5 hours.', payload);
    expect(g.ungrounded).toEqual(['47', '12.5']);
  });

  it('ignores small counts, dates and clock times', () => {
    const g = groundingCheck('Experiment: for 2 rainy days from 2026-12-10, start at 14:00.', payload);
    expect(g.checked).toBe(0);
  });

  it('accepts Turkish decimal commas', () => {
    expect(groundingCheck('Yağmurlu günlerde 6,4 saat.', payload).ungrounded).toEqual([]);
  });
});

describe('prompting', () => {
  it('payload carries period and aggregates only', () => {
    expect(payload.period.days).toBe(30);
    expect(Object.keys(payload.insights[0])).not.toContain('raw');
  });
  it('asks for the selected language and forbids causal claims', () => {
    expect(systemPrompt('tr')).toContain('Turkish');
    expect(systemPrompt('en')).toMatch(/never causes/);
  });
  it('offline summary labels confidence', () => {
    expect(offlineSummary(insights, 'tr')).toContain('belirgin örüntü');
  });
});

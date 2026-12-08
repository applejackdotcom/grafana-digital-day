import { createDataFrame, FieldType } from '@grafana/data';
import { buildGrid, framesToEvents, intensity } from '../data';
import { DDEvent } from '../types';

const H = 3600_000;
// Monday 2026-12-07 00:00 UTC
const MON = Date.UTC(2026, 11, 7);

const ev = (time: number, source: string, category: string, value: number): DDEvent => ({ time, source, category, value, unit: '' });

describe('framesToEvents', () => {
  it('reads the long format of the Digital Day data source', () => {
    const frame = createDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [MON, MON + H] },
        { name: 'source', type: FieldType.string, values: ['screen', 'github'] },
        { name: 'category', type: FieldType.string, values: ['Code', 'repo'] },
        { name: 'value', type: FieldType.number, values: [30, 2] },
        { name: 'unit', type: FieldType.string, values: ['min', 'events'] },
      ],
    });
    expect(framesToEvents([frame])).toEqual([
      { time: MON, source: 'screen', category: 'Code', value: 30, unit: 'min' },
      { time: MON + H, source: 'github', category: 'repo', value: 2, unit: 'events' },
    ]);
  });

  it('falls back to plain time series from any data source', () => {
    const frame = createDataFrame({
      name: 'screen',
      fields: [
        { name: 'Time', type: FieldType.time, values: [MON] },
        { name: 'Safari', type: FieldType.number, values: [12] },
      ],
    });
    expect(framesToEvents([frame])).toEqual([{ time: MON, source: 'screen', category: 'Safari', value: 12, unit: '' }]);
  });
});

describe('buildGrid', () => {
  const events = [
    ev(MON + 10 * H, 'screen', 'Code', 40),
    ev(MON + 10 * H, 'schedule', 'MIS 233', 60),
    ev(MON + 10 * H, 'weather', 'precipitation', 1.5),
    ev(MON + 7 * 24 * H + 10 * H, 'screen', 'Code', 20), // next Monday, same hour
    ev(MON + 22 * H, 'mood', 'mood', 4),
  ];
  const range = { from: MON, to: MON + 14 * 24 * H - 1 };

  it('averages the same weekday-hour across weeks in week mode', () => {
    const g = buildGrid(events, 'week', range, true);
    expect(g.rowLabels).toHaveLength(7);
    const cell = g.cells[0][10];
    expect(cell.samples).toBe(2);
    expect(cell.screen).toBe(30); // (40 + 20) / 2 Mondays
    expect(cell.classes).toEqual(['MIS 233']);
    expect(g.rowMood[0]).toBe(4);
  });

  it('keeps one row per day in days mode', () => {
    const g = buildGrid(events, 'days', range, true);
    expect(g.rowLabels).toHaveLength(14);
    expect(g.rowLabels[0]).toBe('Mon 07.12');
    expect(g.cells[0][10].screen).toBe(40);
    expect(g.cells[0][10].rainMm).toBe(1.5);
    expect(g.cells[7][10].screen).toBe(20);
  });

  it('scales intensity 0..1 per layer', () => {
    const g = buildGrid(events, 'days', range, true);
    expect(intensity(g.cells[0][10], 'screen', g.max)).toBe(1);
    expect(intensity(g.cells[7][10], 'screen', g.max)).toBe(0.5);
    expect(intensity(g.cells[0][3], 'combined', g.max)).toBe(0);
  });
});

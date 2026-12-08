import { FieldType } from '@grafana/data';
import { buildParams, toFrames, toLongFrame, toSummaryFrame, toTimeSeriesFrames } from './frames';
import { ApiRow } from './types';

const rows: ApiRow[] = [
  { time: 1000, source: 'screen', category: 'Safari', value: 10, unit: 'min' },
  { time: 1000, source: 'screen', category: 'Code', value: 30, unit: 'min' },
  { time: 2000, source: 'screen', category: 'Safari', value: 5, unit: 'min' },
  { time: 2000, source: 'weather', category: 'precipitation', value: 1.2, unit: 'mm' },
];

describe('toLongFrame', () => {
  it('keeps every row with typed fields', () => {
    const f = toLongFrame(rows, 'A');
    expect(f.length).toBe(4);
    expect(f.fields.map((x) => x.name)).toEqual(['Time', 'source', 'category', 'value', 'unit']);
    expect(f.fields[0].type).toBe(FieldType.time);
    expect(f.fields[3].values).toEqual([10, 30, 5, 1.2]);
  });
});

describe('toTimeSeriesFrames', () => {
  it('creates one frame per source and category with Grafana units', () => {
    const frames = toTimeSeriesFrames(rows, 'A');
    expect(frames.map((f) => f.name)).toEqual(['screen · Code', 'screen · Safari', 'weather · precipitation']);
    const safari = frames[1];
    expect(safari.fields[1].values).toEqual([10, 5]);
    expect(safari.fields[1].config.unit).toBe('m');
    expect(frames[2].fields[1].config.unit).toBe('lengthmm');
  });
});

describe('toSummaryFrame', () => {
  it('totals per category, largest first', () => {
    const f = toSummaryFrame(rows, 'A');
    expect(f.fields[1].values).toEqual(['Code', 'Safari', 'precipitation']);
    expect(f.fields[2].values).toEqual([30, 15, 1.2]);
  });
});

describe('toFrames', () => {
  it('dispatches on format and returns an empty long frame for no rows', () => {
    expect(toFrames(rows, 'A', 'timeseries')).toHaveLength(3);
    expect(toFrames([], 'B', 'long')[0].length).toBe(0);
  });
});

describe('buildParams', () => {
  it('encodes sources and trims the category list', () => {
    const q = new URLSearchParams(
      buildParams({ from: 1, to: 2, sources: ['screen', 'github'], category: ' Safari, ,Code ', agg: 'day', tzOffsetMinutes: 180 })
    );
    expect(q.get('source')).toBe('screen,github');
    expect(q.get('category')).toBe('Safari,Code');
    expect(q.get('agg')).toBe('day');
    expect(q.get('tzOffsetMinutes')).toBe('180');
  });
  it('omits empty filters', () => {
    const q = new URLSearchParams(buildParams({ from: 1, to: 2, sources: [], agg: 'hour', tzOffsetMinutes: 0 }));
    expect(q.has('source')).toBe(false);
    expect(q.has('category')).toBe(false);
  });
});

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { createDataFrame, dateTime, FieldType, LoadingState, getDefaultTimeRange, EventBusSrv } from '@grafana/data';
import { DigitalDayPanel } from '../components/DigitalDayPanel';
import { DigitalDayOptions } from '../types';

const MON = Date.UTC(2026, 11, 7);
const options: DigitalDayOptions = {
  authors: '',
  mode: 'days',
  layer: 'screen',
  color: 'blue',
  showSchedule: true,
  showWeather: true,
  showMood: true,
  showInsights: true,
  aiProvider: 'offline',
  aiModel: 'claude-opus-5-5',
  language: 'en',
  liveEnabled: false,
  liveUrl: '',
};

function renderPanel(width = 1000) {
  const frame = createDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [MON + 10 * 3600_000, MON + 21 * 3600_000] },
      { name: 'source', type: FieldType.string, values: ['screen', 'github'] },
      { name: 'category', type: FieldType.string, values: ['Code', 'repo'] },
      { name: 'value', type: FieldType.number, values: [42, 3] },
    ],
  });
  const range = getDefaultTimeRange();
  range.from = dateTime(MON);
  range.to = dateTime(MON + 2 * 86400000 - 1);
  const props: any = {
    id: 1,
    data: { series: [frame], state: LoadingState.Done, timeRange: range },
    timeRange: range,
    timeZone: 'utc',
    options,
    width,
    height: 500,
    eventBus: new EventBusSrv(),
    fieldConfig: { defaults: {}, overrides: [] },
  };
  return render(<DigitalDayPanel {...props} />);
}

describe('DigitalDayPanel', () => {
  it('always shows the authors, falling back to the default names', () => {
    renderPanel();
    expect(screen.getByTestId('dd-authors').textContent).toContain('Developed by Deniz Karasakal & Tuna Taçkın');
  });

  it('renders a 24-hour row per day and shows details on click', () => {
    renderPanel();
    const cells = screen.getAllByTestId('dd-cell');
    expect(cells).toHaveLength(2 * 24);
    fireEvent.click(cells[10]);
    expect(screen.getByTestId('dd-detail').textContent).toContain('42.0 screen min');
  });

  it('produces an offline summary without any API key', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('Summarize'));
    expect((await screen.findByTestId('dd-ai')).textContent).toContain('Offline summary');
  });
});

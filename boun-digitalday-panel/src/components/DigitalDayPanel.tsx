import React, { useCallback, useMemo, useState } from 'react';
import { GrafanaTheme2, PanelProps } from '@grafana/data';
import { RefreshEvent } from '@grafana/runtime';
import { css, cx } from '@emotion/css';
import { Button, Icon, Input, useStyles2, useTheme2 } from '@grafana/ui';

import { Cell, DEFAULT_AUTHORS, DigitalDayOptions, Layer } from '../types';
import { buildGrid, framesToEvents, intensity, topEntries } from '../data';
import { computeInsights, Insight } from '../stats';
import { AiResult, apiKeyStore, askClaude, buildPayload, describeAiError, offlineSummary } from '../ai';
import { useLiveFeed } from '../live';

interface Props extends PanelProps<DigitalDayOptions> {}

const LAYER_LABEL: Record<Layer, string> = {
  combined: 'activity (combined)',
  screen: 'screen min',
  github: 'GitHub events',
  ai: 'AI prompts',
  ai_tokens: 'AI tokens',
};

const CONF_ICON: Record<Insight['confidence'], string> = { strong: '●', weak: '◐', none: '○', insufficient: '…' };

function fmt(v: number, digits = 0) {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(digits);
}

export const DigitalDayPanel: React.FC<Props> = ({ options, data, width, height, timeRange, timeZone, eventBus }) => {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  const utc = timeZone === 'utc';
  const [hover, setHover] = useState<Cell>();
  const [selected, setSelected] = useState<Cell>();
  const [ai, setAi] = useState<{ loading: boolean; result?: AiResult; error?: string }>({ loading: false });
  const [keyDraft, setKeyDraft] = useState('');
  const [hasKey, setHasKey] = useState(() => !!apiKeyStore.get());

  const range = useMemo(() => ({ from: timeRange.from.valueOf(), to: timeRange.to.valueOf() }), [timeRange]);
  const events = useMemo(() => framesToEvents(data.series), [data.series]);
  const grid = useMemo(() => buildGrid(events, options.mode, range, utc), [events, options.mode, range, utc]);
  const insights = useMemo(() => computeInsights(events, utc), [events, utc]);

  const reload = useCallback(() => eventBus.publish(new RefreshEvent()), [eventBus]);
  const live = useLiveFeed(options.liveUrl, options.liveEnabled, reload);

  const authors = options.authors?.trim() || DEFAULT_AUTHORS;
  const base = theme.visualization.getColorByName(options.color || 'blue');

  // ---- layout: label column + 24 hour columns; responsive breakpoints
  const narrow = width < 520;
  const sideBySide = options.showInsights && width >= 900;
  const labelW = narrow ? 44 : 78;
  const moodW = options.showMood ? 22 : 0;
  const gridW = (sideBySide ? width * 0.62 : width) - labelW - moodW - 8;
  const cellW = Math.max(6, Math.floor(gridW / 24));
  const headerH = 28;
  const footerH = 22;
  const insightsH = options.showInsights && !sideBySide ? Math.min(220, height * 0.42) : 0;
  const gridH = height - headerH - footerH - insightsH - 20;
  const cellH = Math.max(6, Math.min(cellW * 1.4, Math.floor(gridH / Math.max(1, grid.rowLabels.length))));

  const runAi = async () => {
    const payload = buildPayload(insights, range.from, range.to);
    if (options.aiProvider !== 'claude' || !apiKeyStore.get()) {
      setAi({ loading: false, result: { text: offlineSummary(insights, options.language), model: 'offline', grounding: { checked: 0, ungrounded: [] } } });
      return;
    }
    setAi({ loading: true });
    try {
      const result = await askClaude(payload, { apiKey: apiKeyStore.get(), model: options.aiModel, lang: options.language });
      setAi({ loading: false, result });
    } catch (e) {
      setAi({ loading: false, error: describeAiError(e) });
    }
  };

  const detail = hover ?? selected;

  const renderCell = (c: Cell) => {
    const v = intensity(c, options.layer, grid.max);
    const isClass = options.showSchedule && c.classMinutes >= 30;
    const wet = options.showWeather && c.rainMm >= 0.2;
    const isSel = selected && selected.row === c.row && selected.hour === c.hour;
    return (
      <div
        key={c.hour}
        data-testid="dd-cell"
        className={cx(styles.cell, isClass && styles.classCell, isSel && styles.selected)}
        style={{
          width: cellW - 2,
          height: cellH - 2,
          background: v > 0 ? base : theme.colors.background.secondary,
          opacity: v > 0 ? 0.25 + 0.75 * v : 1,
        }}
        onMouseEnter={() => setHover(c)}
        onMouseLeave={() => setHover(undefined)}
        onClick={() => setSelected(isSel ? undefined : c)}
      >
        {wet && <span className={styles.rainDot} title={`${c.rainMm.toFixed(1)} mm rain`} />}
      </div>
    );
  };

  const heatmap = (
    <div className={styles.gridWrap} style={{ maxHeight: gridH + 18 }}>
      <div className={styles.row}>
        <div style={{ width: labelW }} />
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className={styles.hourLabel} style={{ width: cellW }}>
            {h % (narrow ? 6 : cellW < 18 ? 3 : 1) === 0 ? h : ''}
          </div>
        ))}
      </div>
      {grid.cells.map((rowCells, r) => (
        <div className={styles.row} key={r}>
          <div className={styles.rowLabel} style={{ width: labelW, height: cellH }}>
            {narrow ? grid.rowLabels[r].slice(0, 3) : grid.rowLabels[r]}
          </div>
          {rowCells.map(renderCell)}
          {options.showMood && (
            <div className={styles.mood} style={{ width: moodW, height: cellH }} title="mood (1-5)">
              {grid.rowMood[r] !== undefined ? moodEmoji(grid.rowMood[r] as number) : ''}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  const detailBox = detail && (
    <div className={styles.detail} data-testid="dd-detail">
      <strong>
        {grid.rowLabels[detail.row]} {String(detail.hour).padStart(2, '0')}:00
        {grid.mode === 'week' && <span className={styles.muted}> · average of {detail.samples} days</span>}
      </strong>
      <div>
        <Icon name="monitor" size="sm" /> {fmt(detail.screen, 1)} screen min
        {topEntries(detail.apps, 3).length > 0 && (
          <span className={styles.muted}> ({topEntries(detail.apps, 3).map(([k, v]) => `${k} ${fmt(v, 0)}`).join(', ')})</span>
        )}
      </div>
      {detail.github > 0 && (
        <div>
          <Icon name="github" size="sm" /> {fmt(detail.github, 1)} GitHub · {topEntries(detail.repos, 2).map(([k]) => k).join(', ')}
        </div>
      )}
      {(detail.ai > 0 || detail.aiTokens > 0) && (
        <div>
          <Icon name="ai" size="sm" /> {fmt(detail.ai, 1)} AI prompts{detail.aiTokens > 0 ? ` · ${fmt(detail.aiTokens)} tokens` : ''}
        </div>
      )}
      {detail.classMinutes > 0 && (
        <div>
          <Icon name="book" size="sm" /> {detail.classes.join(', ')} ({fmt(detail.classMinutes)} min)
        </div>
      )}
      {(detail.temperature !== undefined || detail.rainMm > 0) && (
        <div>
          <Icon name="cloud" size="sm" /> {detail.temperature !== undefined ? `${detail.temperature.toFixed(1)}°C` : ''}
          {detail.rainMm > 0 ? ` · ${detail.rainMm.toFixed(1)} mm rain` : ' · dry'}
        </div>
      )}
    </div>
  );

  const insightsBox = options.showInsights && (
    <div className={styles.insights} style={sideBySide ? { width: width * 0.38 - 12, maxHeight: height - headerH - footerH } : { maxHeight: insightsH }}>
      <div className={styles.insightsHead}>
        <strong>Insights</strong>
        <Button size="sm" variant="secondary" icon={ai.loading ? 'spinner' : 'ai'} onClick={runAi} disabled={ai.loading || !insights.length}>
          {options.aiProvider === 'claude' && hasKey ? 'Ask Claude' : 'Summarize'}
        </Button>
      </div>
      {options.aiProvider === 'claude' && !hasKey && (
        <div className={styles.keyRow}>
          <Input
            type="password"
            placeholder="Anthropic API key (stored in this browser only)"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.currentTarget.value)}
          />
          <Button
            size="sm"
            onClick={() => {
              apiKeyStore.set(keyDraft);
              setHasKey(!!keyDraft);
              setKeyDraft('');
            }}
          >
            Save
          </Button>
        </div>
      )}
      {ai.error && <div className={styles.error}>{ai.error}</div>}
      {ai.result && (
        <div className={styles.aiText} data-testid="dd-ai">
          {ai.result.text}
          <div className={styles.muted}>
            {ai.result.model === 'offline'
              ? 'Offline summary (no model used)'
              : `${ai.result.model} · grounding: ${ai.result.grounding.checked - ai.result.grounding.ungrounded.length}/${ai.result.grounding.checked} numbers traced to the data`}
            {ai.result.grounding.ungrounded.length > 0 && (
              <span className={styles.warn}> · unverified: {ai.result.grounding.ungrounded.join(', ')}</span>
            )}
            {hasKey && options.aiProvider === 'claude' && (
              <a
                className={styles.link}
                onClick={() => {
                  apiKeyStore.set('');
                  setHasKey(false);
                }}
              >
                {' '}
                · forget key
              </a>
            )}
          </div>
        </div>
      )}
      {!ai.result &&
        insights.map((i) => (
          <div key={i.id} className={styles.insight} title={i.p !== undefined ? `p = ${i.p} (permutation test), n = ${i.n}` : `n = ${i.n}`}>
            <span className={styles.conf}>{CONF_ICON[i.confidence]}</span> {i.text}
          </div>
        ))}
      {!insights.length && <div className={styles.muted}>No data in this time range yet.</div>}
    </div>
  );

  return (
    <div className={styles.wrapper} style={{ width, height }} data-testid="dd-panel">
      <div className={styles.header} style={{ height: headerH }}>
        <span className={styles.muted}>
          {grid.mode === 'week' ? 'Average week' : 'Day by day'} · color = {LAYER_LABEL[options.layer]}
          {options.showSchedule && ' · outlined = class'}
          {options.showWeather && ' · blue dot = rain'}
        </span>
        {options.liveEnabled && (
          <span className={cx(styles.live, live.status === 'live' ? styles.liveOn : styles.liveOff)} data-testid="dd-live">
            ● {live.status === 'live' ? (live.now?.app ? `LIVE · ${live.now.app}` : 'LIVE') : live.status === 'connecting' ? 'connecting…' : 'offline'}
          </span>
        )}
      </div>
      <div className={styles.body} style={{ flexDirection: sideBySide ? 'row' : 'column' }}>
        <div className={styles.left}>
          {heatmap}
          {detailBox}
        </div>
        {insightsBox}
      </div>
      <div className={styles.footer} style={{ height: footerH }} data-testid="dd-authors">
        Developed by {authors} · MIS 233, Boğaziçi University
      </div>
    </div>
  );
};

function moodEmoji(m: number) {
  return m >= 4.5 ? '😄' : m >= 3.5 ? '🙂' : m >= 2.5 ? '😐' : m >= 1.5 ? '🙁' : '😞';
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css`
    display: flex;
    flex-direction: column;
    font-size: ${theme.typography.bodySmall.fontSize};
    overflow: hidden;
  `,
  header: css`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    white-space: nowrap;
    overflow: hidden;
  `,
  body: css`
    display: flex;
    flex: 1;
    gap: 12px;
    min-height: 0;
  `,
  left: css`
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  `,
  gridWrap: css`
    overflow-y: auto;
    position: relative;
  `,
  row: css`
    display: flex;
    align-items: center;
  `,
  hourLabel: css`
    text-align: center;
    color: ${theme.colors.text.secondary};
    font-size: 10px;
  `,
  rowLabel: css`
    color: ${theme.colors.text.secondary};
    font-size: 11px;
    display: flex;
    align-items: center;
    white-space: nowrap;
    overflow: hidden;
  `,
  cell: css`
    margin: 1px;
    border-radius: 2px;
    position: relative;
    cursor: pointer;
    transition: transform 0.08s;
    &:hover {
      transform: scale(1.25);
      z-index: 2;
      outline: 1px solid ${theme.colors.text.primary};
    }
  `,
  classCell: css`
    box-shadow: inset 0 0 0 2px ${theme.colors.warning.main};
  `,
  selected: css`
    outline: 2px solid ${theme.colors.primary.main};
    z-index: 3;
  `,
  rainDot: css`
    position: absolute;
    right: 1px;
    top: 1px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: ${theme.visualization.getColorByName('light-blue')};
    box-shadow: 0 0 0 1px ${theme.colors.background.primary};
  `,
  mood: css`
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
  `,
  detail: css`
    margin-top: 6px;
    padding: 6px 8px;
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    background: ${theme.colors.background.secondary};
    display: flex;
    flex-direction: column;
    gap: 2px;
  `,
  insights: css`
    overflow-y: auto;
    padding: 6px 8px;
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    display: flex;
    flex-direction: column;
    gap: 6px;
  `,
  insightsHead: css`
    display: flex;
    justify-content: space-between;
    align-items: center;
  `,
  insight: css`
    line-height: 1.35;
  `,
  conf: css`
    color: ${theme.colors.primary.text};
  `,
  keyRow: css`
    display: flex;
    gap: 6px;
  `,
  aiText: css`
    white-space: pre-wrap;
    line-height: 1.4;
  `,
  error: css`
    color: ${theme.colors.error.text};
  `,
  warn: css`
    color: ${theme.colors.warning.text};
  `,
  link: css`
    cursor: pointer;
    color: ${theme.colors.text.link};
  `,
  muted: css`
    color: ${theme.colors.text.secondary};
  `,
  live: css`
    font-weight: ${theme.typography.fontWeightMedium};
  `,
  liveOn: css`
    color: ${theme.colors.success.text};
  `,
  liveOff: css`
    color: ${theme.colors.text.disabled};
  `,
  footer: css`
    color: ${theme.colors.text.secondary};
    text-align: right;
    font-size: 11px;
    padding-top: 4px;
  `,
});

import { PanelPlugin } from '@grafana/data';
import { DigitalDayOptions, DEFAULT_AUTHORS } from './types';
import { DigitalDayPanel } from './components/DigitalDayPanel';
import { DEFAULT_MODEL } from './ai';

export const plugin = new PanelPlugin<DigitalDayOptions>(DigitalDayPanel).setPanelOptions((builder) =>
  builder
    .addTextInput({
      path: 'authors',
      name: 'Developed by',
      description: 'Names shown in the panel footer',
      defaultValue: DEFAULT_AUTHORS,
    })
    .addRadio({
      path: 'mode',
      name: 'Rows',
      category: ['Grid'],
      defaultValue: 'week',
      settings: {
        options: [
          { value: 'week', label: 'Average week', description: 'Mon–Sun, averaged over the time range' },
          { value: 'days', label: 'Day by day', description: 'One row per calendar day' },
        ],
      },
    })
    .addSelect({
      path: 'layer',
      name: 'Color by',
      category: ['Grid'],
      defaultValue: 'combined',
      settings: {
        options: [
          { value: 'combined', label: 'Combined activity' },
          { value: 'screen', label: 'Screen time' },
          { value: 'github', label: 'GitHub activity' },
          { value: 'ai', label: 'AI prompts' },
          { value: 'ai_tokens', label: 'AI tokens' },
        ],
      },
    })
    .addColorPicker({ path: 'color', name: 'Color', category: ['Grid'], defaultValue: 'blue' })
    .addBooleanSwitch({ path: 'showSchedule', name: 'Outline class hours', category: ['Overlays'], defaultValue: true })
    .addBooleanSwitch({ path: 'showWeather', name: 'Mark rainy hours', category: ['Overlays'], defaultValue: true })
    .addBooleanSwitch({ path: 'showMood', name: 'Show mood per row', category: ['Overlays'], defaultValue: true })
    .addBooleanSwitch({ path: 'showInsights', name: 'Show insights', category: ['Insights & AI'], defaultValue: true })
    .addRadio({
      path: 'aiProvider',
      name: 'Summaries',
      category: ['Insights & AI'],
      defaultValue: 'offline',
      settings: {
        options: [
          { value: 'offline', label: 'Offline (statistics only)' },
          { value: 'claude', label: 'Claude API' },
        ],
      },
    })
    .addTextInput({
      path: 'aiModel',
      name: 'Claude model',
      category: ['Insights & AI'],
      defaultValue: DEFAULT_MODEL,
      showIf: (o) => o.aiProvider === 'claude',
    })
    .addRadio({
      path: 'language',
      name: 'Summary language',
      description: 'Language of the Claude summary',
      category: ['Insights & AI'],
      defaultValue: 'en',
      settings: {
        options: [
          { value: 'tr', label: 'Türkçe' },
          { value: 'en', label: 'English' },
        ],
      },
    })
    .addBooleanSwitch({ path: 'liveEnabled', name: 'Live updates (WebSocket)', category: ['Live'], defaultValue: true })
    .addTextInput({
      path: 'liveUrl',
      name: 'WebSocket URL',
      category: ['Live'],
      defaultValue: 'ws://localhost:8090/live',
      showIf: (o) => o.liveEnabled,
    })
);

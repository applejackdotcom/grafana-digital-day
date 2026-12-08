export type GridMode = 'week' | 'days';
export type Layer = 'combined' | 'screen' | 'github' | 'ai' | 'ai_tokens';
export type AiProvider = 'offline' | 'claude';
export type Language = 'tr' | 'en';

export interface DigitalDayOptions {
  /** Shown in the footer of the panel; the course requires the authors' names to be visible. */
  authors: string;
  mode: GridMode;
  layer: Layer;
  color: string;
  showSchedule: boolean;
  showWeather: boolean;
  showMood: boolean;
  showInsights: boolean;
  aiProvider: AiProvider;
  aiModel: string;
  language: Language;
  liveEnabled: boolean;
  liveUrl: string;
}

export const DEFAULT_AUTHORS = 'Deniz Karasakal & Tuna Taçkın';

/** One normalised hourly measurement, whatever data source it came from. */
export interface DDEvent {
  time: number;
  source: string;
  category: string;
  value: number;
  unit: string;
}

/** Everything known about one hour (or one weekday-hour slot in week mode). */
export interface Cell {
  row: number;
  hour: number;
  /** Start of the hour; undefined in week mode, where a cell spans many weeks. */
  time?: number;
  /** How many calendar days were folded into this cell (1 in days mode). */
  samples: number;
  screen: number;
  github: number;
  ai: number;
  aiTokens: number;
  classMinutes: number;
  classes: string[];
  rainMm: number;
  temperature?: number;
  apps: Record<string, number>;
  repos: Record<string, number>;
}

export interface Grid {
  mode: GridMode;
  rowLabels: string[];
  /** Mood per row (average), when any mood was logged. */
  rowMood: Array<number | undefined>;
  cells: Cell[][];
  /** Max value of every layer, for colour scaling. */
  max: Record<Layer, number>;
}

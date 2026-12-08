import { DataSourceJsonData } from '@grafana/data';
import { DataQuery } from '@grafana/schema';

/**
 * long        one frame: Time | source | category | value | unit  (what the Digital Day panel reads)
 * timeseries  one frame per source+category, ready for Grafana's own Time series / Bar chart panels
 * summary     one table: source | category | total | unit  (for bar gauges / pie charts)
 */
export type QueryFormat = 'long' | 'timeseries' | 'summary';
export type Aggregation = 'hour' | 'day';

export interface DDQuery extends DataQuery {
  sources: string[];
  /** comma separated category filter, e.g. "Safari,Code"; template variables allowed */
  category?: string;
  agg: Aggregation;
  format: QueryFormat;
}

export const DEFAULT_QUERY: Partial<DDQuery> = {
  sources: [],
  agg: 'hour',
  format: 'long',
};

export interface DDOptions extends DataSourceJsonData {
  /** Where Grafana's server can reach the Digital Day API, e.g. http://api:8090 */
  apiUrl?: string;
}

export interface ApiRow {
  time: number;
  source: string;
  category: string;
  value: number;
  unit: string;
}

export interface ApiSource {
  source: string;
  unit: string;
  categories: string[];
}

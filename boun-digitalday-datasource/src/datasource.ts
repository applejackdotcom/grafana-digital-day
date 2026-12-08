import { getBackendSrv, getTemplateSrv, isFetchError } from '@grafana/runtime';
import {
  CoreApp,
  DataQueryRequest,
  DataQueryResponse,
  DataSourceApi,
  DataSourceInstanceSettings,
  MetricFindValue,
  ScopedVars,
} from '@grafana/data';
import { lastValueFrom } from 'rxjs';

import { ApiRow, ApiSource, DDOptions, DDQuery, DEFAULT_QUERY } from './types';
import { buildParams, toFrames } from './frames';

/** Name of the route in plugin.json; Grafana's data proxy forwards it to jsonData.apiUrl. */
const ROUTE = 'dd';

export class DataSource extends DataSourceApi<DDQuery, DDOptions> {
  baseUrl: string;
  apiUrl: string;

  constructor(instanceSettings: DataSourceInstanceSettings<DDOptions>) {
    super(instanceSettings);
    this.baseUrl = `${instanceSettings.url}/${ROUTE}`;
    this.apiUrl = instanceSettings.jsonData.apiUrl || '(not set)';
  }

  getDefaultQuery(_: CoreApp): Partial<DDQuery> {
    return DEFAULT_QUERY;
  }

  async query(options: DataQueryRequest<DDQuery>): Promise<DataQueryResponse> {
    const from = options.range.from.valueOf();
    const to = options.range.to.valueOf();
    // Bucket days in the dashboard's timezone, not UTC.
    const tzOffsetMinutes = options.range.from.utcOffset();
    const targets = options.targets.filter((t) => !t.hide);

    const data = (
      await Promise.all(
        targets.map(async (t) => {
          const params = buildParams({
            from,
            to,
            sources: (t.sources ?? []).map((s) => this.interpolate(s, options.scopedVars)),
            category: this.interpolate(t.category ?? '', options.scopedVars),
            agg: t.agg ?? 'hour',
            tzOffsetMinutes,
          });
          const res = await this.get<{ rows: ApiRow[] }>('/api/events', params);
          return toFrames(res.rows, t.refId, t.format ?? 'long');
        })
      )
    ).flat();

    return { data };
  }

  /** Sources and their categories, for the query editor and template variables. */
  async getSources(): Promise<ApiSource[]> {
    return this.get<ApiSource[]>('/api/sources');
  }

  /** Template variable support: `sources` lists sources, `categories(<source>)` lists categories. */
  async metricFindQuery(query: string): Promise<MetricFindValue[]> {
    const list = await this.getSources();
    const m = /^categories\((.+)\)$/.exec(query.trim());
    if (m) {
      const src = list.find((s) => s.source === this.interpolate(m[1]));
      return (src?.categories ?? []).map((text) => ({ text }));
    }
    return list.map((s) => ({ text: s.source }));
  }

  interpolate(value: string, scopedVars?: ScopedVars): string {
    return getTemplateSrv().replace(value, scopedVars, 'csv');
  }

  async get<T>(path: string, params?: string): Promise<T> {
    try {
      const res = await lastValueFrom(
        getBackendSrv().fetch<T>({
          url: `${this.baseUrl}${path}${params ? `?${params}` : ''}`,
          showErrorAlert: false,
        })
      );
      return res.data;
    } catch (err) {
      throw new Error(describeError(err, this.apiUrl));
    }
  }

  async testDatasource() {
    try {
      const health = await this.get<{ status: string; rows: number }>('/health');
      if (health.rows === 0) {
        return {
          status: 'warning',
          message: `Connected to ${this.apiUrl}, but events.csv is empty. Run python3 collectors/sample_data.py or collect_all.py.`,
        };
      }
      return { status: 'success', message: `Connected to ${this.apiUrl}: ${health.rows} hourly rows available.` };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : String(err) };
    }
  }
}

/** Turn proxy / network failures into a message a user can act on. */
export function describeError(err: unknown, apiUrl: string): string {
  if (isFetchError(err)) {
    if (err.status === 502 || err.status === 503 || err.status === 504 || !err.status) {
      return `Digital Day API is unreachable at ${apiUrl}. Is the "api" container (or python3 server/server.py) running?`;
    }
    const detail = (err.data as { error?: string; message?: string } | undefined)?.error ?? err.data?.message;
    return `Digital Day API error ${err.status}${detail ? `: ${detail}` : err.statusText ? `: ${err.statusText}` : ''}`;
  }
  return err instanceof Error ? err.message : `Digital Day API request failed: ${String(err)}`;
}

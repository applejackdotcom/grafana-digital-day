import React, { ChangeEvent, useEffect, useState } from 'react';
import { Combobox, ComboboxOption, InlineField, Input, MultiCombobox, RadioButtonGroup, Stack } from '@grafana/ui';
import { QueryEditorProps, SelectableValue } from '@grafana/data';
import { DataSource } from '../datasource';
import { Aggregation, ApiSource, DDOptions, DDQuery, QueryFormat } from '../types';

type Props = QueryEditorProps<DataSource, DDQuery, DDOptions>;

const AGG_OPTIONS: Array<SelectableValue<Aggregation>> = [
  { label: 'Hour', value: 'hour' },
  { label: 'Day', value: 'day' },
];

const FORMAT_OPTIONS: Array<ComboboxOption<QueryFormat>> = [
  { label: 'Long (Digital Day panel)', value: 'long', description: 'Time | source | category | value' },
  { label: 'Time series', value: 'timeseries', description: 'One series per source and category' },
  { label: 'Summary table', value: 'summary', description: 'Totals per category' },
];

export function QueryEditor({ query, onChange, onRunQuery, datasource }: Props) {
  const [sources, setSources] = useState<ApiSource[]>([]);
  const [loadError, setLoadError] = useState<string>();

  useEffect(() => {
    datasource
      .getSources()
      .then((s) => {
        setSources(s);
        setLoadError(undefined);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [datasource]);

  const update = (patch: Partial<DDQuery>, run = true) => {
    onChange({ ...query, ...patch });
    if (run) {
      onRunQuery();
    }
  };

  const sourceOptions = sources.map((s) => ({
    label: s.source,
    value: s.source,
    description: `${s.unit} · ${s.categories.length} categories`,
  }));
  const categoryHint = sources
    .filter((s) => !query.sources?.length || query.sources.includes(s.source))
    .flatMap((s) => s.categories)
    .slice(0, 6)
    .join(', ');

  return (
    <Stack gap={1} wrap="wrap">
      <InlineField label="Sources" labelWidth={12} invalid={!!loadError} error={loadError} tooltip="Empty = all sources">
        <MultiCombobox
          aria-label="Sources"
          width={40}
          options={sourceOptions}
          value={query.sources ?? []}
          placeholder="All sources"
          createCustomValue
          onChange={(v) => update({ sources: v.map((o) => o.value).filter(Boolean) })}
        />
      </InlineField>
      <InlineField label="Category" labelWidth={12} tooltip="Comma separated filter; template variables allowed">
        <Input
          aria-label="Category"
          width={30}
          value={query.category ?? ''}
          placeholder={categoryHint ? `e.g. ${categoryHint}` : 'All categories'}
          onChange={(e: ChangeEvent<HTMLInputElement>) => update({ category: e.target.value }, false)}
          onBlur={onRunQuery}
        />
      </InlineField>
      <InlineField label="Bucket" labelWidth={10}>
        <RadioButtonGroup options={AGG_OPTIONS} value={query.agg ?? 'hour'} onChange={(agg) => update({ agg })} />
      </InlineField>
      <InlineField label="Format" labelWidth={10}>
        <Combobox
          aria-label="Format"
          width={28}
          options={FORMAT_OPTIONS}
          value={query.format ?? 'long'}
          onChange={(v) => update({ format: v.value })}
        />
      </InlineField>
    </Stack>
  );
}

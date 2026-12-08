import React, { ChangeEvent } from 'react';
import { InlineField, Input, Stack, Text } from '@grafana/ui';
import { DataSourcePluginOptionsEditorProps } from '@grafana/data';
import { DDOptions } from '../types';

interface Props extends DataSourcePluginOptionsEditorProps<DDOptions> {}

export function ConfigEditor({ onOptionsChange, options }: Props) {
  const onUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    onOptionsChange({ ...options, jsonData: { ...options.jsonData, apiUrl: event.target.value.trim() } });
  };

  return (
    <Stack direction="column" gap={1}>
      <InlineField
        label="API URL"
        labelWidth={14}
        interactive
        tooltip="Address of the Digital Day API as seen from the Grafana server. Inside docker compose this is http://api:8090; for a Grafana running on your machine use http://localhost:8090."
      >
        <Input
          id="config-editor-api-url"
          onChange={onUrlChange}
          value={options.jsonData.apiUrl ?? ''}
          placeholder="http://api:8090"
          width={40}
        />
      </InlineField>
      <Text color="secondary" variant="bodySmall">
        Digital Day data source by Deniz Karasakal &amp; Tuna Taçkın (MIS 233, Boğaziçi University)
      </Text>
    </Stack>
  );
}

import { test, expect } from '@grafana/plugin-e2e';

test('smoke: should render the API URL field and the authors', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  await createDataSourceConfigPage({ type: ds.type });
  await expect(page.getByLabel('API URL')).toBeVisible();
  await expect(page.getByText(/Deniz Karasakal/)).toBeVisible();
});

import { test, expect } from '@grafana/plugin-e2e';

test('shows the authors in the panel footer', async ({ gotoPanelEditPage, readProvisionedDashboard, page }) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  await gotoPanelEditPage({ dashboard, id: '1' });
  await expect(page.getByTestId('dd-authors')).toContainText('Developed by');
});

test('renders the hour grid when data is passed to the panel', async ({ panelEditPage, readProvisionedDataSource, page }) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  await panelEditPage.datasource.set(ds.name);
  await panelEditPage.setVisualization('Digital Day');
  await expect(page.getByTestId('dd-cell').first()).toBeVisible();
});

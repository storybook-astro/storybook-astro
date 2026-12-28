import { test, expect } from '@playwright/test';

test('the Astro panel shows what a server-rendered story ships, and its render time', async ({ page }) => {
  await page.goto('/?path=/story/server-decorated-island--default');
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();

  await expect(page.getByText(/Server build: rendered in \d.* round trip \d/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Islands' })).toContainText('client:load');
  await expect(page.getByRole('region', { name: 'Styles' })).toContainText('.css');
  await expect(page.getByRole('region', { name: 'HTML' })).toContainText('data-testid="decorator-wrapper"');
});

test('the Astro panel follows a Controls change', async ({ page }) => {
  await page.goto('/?path=/story/astro-code-tabs--react-hydrated');
  await page.locator('#control-framework').selectOption('vue');
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();

  await expect(page.getByRole('region', { name: 'Islands' })).toContainText('VueCodeTabs');
});

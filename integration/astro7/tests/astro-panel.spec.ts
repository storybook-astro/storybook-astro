import { test, expect } from '@playwright/test';

test('the Astro panel shows what a prerendered story ships', async ({ page }) => {
  await page.goto('/?path=/story/astro-code-tabs--react-hydrated');
  await expect(page.frameLocator('#storybook-preview-iframe').getByTestId('astro-code-tabs')).toBeVisible();

  // Opened after the story rendered, so it shows a render it wasn't there for.
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();

  await expect(page.getByText('Static build: prerendered at build time.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Islands' }).getByRole('row', { name: 'ReactCodeTabs' })).toContainText(
    'client:load'
  );
  await expect(page.getByRole('region', { name: 'Styles' })).toContainText('Astro islands');

  const html = page.getByRole('region', { name: 'HTML' });

  await expect(html).toContainText('data-testid="astro-code-tabs"');
  // Astro's own island scripts are left out.
  await expect(html).not.toContainText('customElements');
});

test('the Astro panel renders nothing while another tab is open', async ({ page }) => {
  const islands = page.getByRole('region', { name: 'Islands', includeHidden: true });

  await page.goto('/?path=/story/astro-code-tabs--react-hydrated');
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();
  await expect(islands).toHaveCount(1);

  // Storybook keeps the panel mounted, and highlighting HTML there would slow it down.
  await page.getByRole('tab', { name: 'Controls' }).click();
  await expect(islands).toHaveCount(0);

  // A story rendered in the meantime shows once the tab is open again.
  await page.locator('[data-item-id="astro-code-tabs--vue-hydrated"]').click();
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();
  await expect(islands).toContainText('VueCodeTabs');
});

test('the Astro panel follows the story, and is not there for a React story', async ({ page }) => {
  await page.goto('/?path=/story/astro-code-tabs--react-hydrated');
  await page.getByRole('tab', { name: 'Astro', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Islands' })).toContainText('ReactCodeTabs');

  await page.locator('[data-item-id="astro-code-tabs--vue-hydrated"]').click();
  await expect(page.getByRole('region', { name: 'Islands' })).toContainText('VueCodeTabs');

  await page.goto('/?path=/story/react-counter--default');
  await expect(page.getByRole('tab', { name: 'Controls' })).toBeVisible();
  await expect(page.frameLocator('#storybook-preview-iframe').getByRole('button').first()).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Astro', exact: true })).toHaveCount(0);
});

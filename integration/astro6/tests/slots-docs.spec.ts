import { test, expect } from '@playwright/test';

// As in astro7, but with the Docgen Server off, so the rows come from the
// preview. The Docs props table lists a component's slots, with the description from
// its `@slot` comment, whether or not a story passes slot content (issue #188).
// The slot's text control (issue #203) isn't checked here: a static build
// disables every control, since its stories are prerendered.
test.describe('Slots in the Docs props table', () => {
  test('ImageText lists its default slot with its description', async ({ page }) => {
    await page.goto('/iframe.html?viewMode=docs&id=astro-imagetext--docs');

    const table = page.locator('.docblock-argstable').first();

    await expect(table).toBeVisible();
    await expect(table.getByRole('button', { name: 'Hide slots items' }).first()).toBeVisible();

    const slotRow = table.locator('tr', { hasText: 'The text column, shown beside the image' });

    await expect(slotRow).toContainText('default');
    await expect(slotRow).toContainText('default slot');
  });

  // The whole `args.slots` object, next to the per-slot rows (issue #311).
  test('the slots row is only there for a slot without its own text control', async ({ page }) => {
    const slotsRow = page.locator('.docblock-argstable').first().getByRole('cell', { name: 'slots', exact: true });
    const defaultSlotRow = page.locator('.docblock-argstable').first().getByRole('cell', { name: 'default', exact: true });

    await page.goto('/iframe.html?viewMode=docs&id=astro-imagetext--docs');
    await expect(defaultSlotRow).toBeVisible();
    await expect(slotsRow).toHaveCount(0);

    // Its first story passes a component.
    await page.goto('/iframe.html?viewMode=docs&id=astro-nesting-slot--docs');
    await expect(defaultSlotRow).toBeVisible();
    await expect(slotsRow).toBeVisible();
  });
});

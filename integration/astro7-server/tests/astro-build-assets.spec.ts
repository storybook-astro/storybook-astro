import { test, expect } from '@playwright/test';

// The render app is built by `astro build` with the project's astro.config, so
// Astro handles fonts and CSS assets as it does for a page of the site
// (#247, #305).
test('a font declared in astro.config renders in a server build', async ({ page }) => {
  await page.goto('/iframe.html?id=astro-fontdemo--default&viewMode=story');

  await expect(page.getByTestId('font-demo')).toHaveCSS('font-family', /Inter/);
});

test('an asset that component CSS loads with url() is served', async ({ page, request }) => {
  await page.goto('/iframe.html?id=astro-urlasset--default&viewMode=story');

  const background = await page
    .getByTestId('url-asset')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  const assetUrl = background.match(/url\("?([^")]+)"?\)/)?.[1];

  expect(assetUrl).toContain('/_astro/');
  expect((await request.get(assetUrl!)).status()).toBe(200);
});

// #154: an imported .svg passed as an arg renders as an inline SVG component.
test('an SVG passed as an arg renders inline', async ({ page }) => {
  await page.goto('/iframe.html?id=astro-svgiconprop--default&viewMode=story');

  const card = page.getByTestId('svg-icon-prop');

  await expect(card.locator('svg')).toBeVisible();
  await expect(card).toContainText('Starred');
});

import { test, expect, type Page } from '@playwright/test';

// A Storybook served under a subpath, behind a proxy that strips it
// (scripts/subpath-proxy.mjs, started by playwright.config.ts). The preview
// has to reach its render API, and load every file a story uses, under the
// subpath: the proxy answers 404 anywhere else.
const SUBPATH = 'http://127.0.0.1:6020/sb/';

/**
 * What a page fetched that the subpath doesn't serve: a request on the proxy
 * outside the subpath, or a response under it that failed.
 */
function missedRequests(page: Page) {
  const missed: string[] = [];
  const proxy = new URL(SUBPATH).origin;

  page.on('request', (request) => {
    const url = new URL(request.url());

    if (url.origin === proxy && !url.pathname.startsWith('/sb/')) {
      missed.push(`outside the subpath: ${url.pathname}`);
    }
  });
  page.on('response', (response) => {
    const url = new URL(response.url());

    if (url.origin === proxy && url.pathname.startsWith('/sb/') && response.status() >= 400) {
      missed.push(`${response.status()}: ${url.pathname}`);
    }
  });

  return missed;
}

test('a decorated island story renders through the render API and hydrates', async ({ page }) => {
  const missed = missedRequests(page);

  await page.goto(`${SUBPATH}iframe.html?id=server-decorated-island--default&viewMode=story`);

  const wrapper = page.getByTestId('decorator-wrapper');

  await expect(wrapper).toHaveCSS('border-top-style', 'dashed');

  const yarnTab = wrapper.getByRole('tab', { name: 'yarn' });

  await yarnTab.click();
  await expect(yarnTab).toHaveAttribute('aria-selected', 'true');
  expect(missed).toEqual([]);
});

test('an asset that component CSS loads with url() comes from the subpath', async ({ page, request }) => {
  const missed = missedRequests(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-urlasset--default&viewMode=story`);

  await expect
    .poll(() => page.getByTestId('url-asset').evaluate((element) => getComputedStyle(element).backgroundImage))
    .toContain('/sb/_astro/');

  const background = await page.getByTestId('url-asset').evaluate((element) => getComputedStyle(element).backgroundImage);
  const assetUrl = /url\("?([^")]+)"?\)/.exec(background)?.[1];

  expect((await request.get(assetUrl!)).status()).toBe(200);
  expect(missed).toEqual([]);
});

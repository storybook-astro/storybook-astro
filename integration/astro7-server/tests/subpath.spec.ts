import { test, expect, type Page } from '@playwright/test';

// A Storybook served under a subpath, behind a proxy that strips it
// (scripts/subpath-proxy.mjs, started by playwright.config.ts). The preview
// has to reach its render API, and load every file a story uses, under the
// subpath: the proxy answers 404 anywhere else.
const SUBPATH = 'http://127.0.0.1:6020/sb/';

/** The paths a page requests on the proxy outside the subpath. */
function requestsOutsideSubpath(page: Page) {
  const outside: string[] = [];

  page.on('request', (request) => {
    const url = new URL(request.url());

    if (url.origin === new URL(SUBPATH).origin && !url.pathname.startsWith('/sb/')) {
      outside.push(url.pathname);
    }
  });

  return outside;
}

test('a decorated island story renders through the render API and hydrates', async ({ page }) => {
  const outside = requestsOutsideSubpath(page);

  await page.goto(`${SUBPATH}iframe.html?id=server-decorated-island--default&viewMode=story`);

  const wrapper = page.getByTestId('decorator-wrapper');

  await expect(wrapper).toHaveCSS('border-top-style', 'dashed');

  const yarnTab = wrapper.getByRole('tab', { name: 'yarn' });

  await yarnTab.click();
  await expect(yarnTab).toHaveAttribute('aria-selected', 'true');
  expect(outside).toEqual([]);
});

test('an asset that component CSS loads with url() comes from the subpath', async ({ page }) => {
  const outside = requestsOutsideSubpath(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-urlasset--default&viewMode=story`);

  await expect
    .poll(() => page.getByTestId('url-asset').evaluate((element) => getComputedStyle(element).backgroundImage))
    .toContain('/sb/_astro/');
  expect(outside).toEqual([]);
});

import { test, expect, type Page } from '@playwright/test';

// A Storybook served under a subpath, behind a proxy that strips it
// (scripts/subpath-proxy.mjs, started by playwright.config.ts). Every file a
// story loads has to come from under the subpath: the proxy answers 404
// anywhere else.
const SUBPATH = 'http://127.0.0.1:6009/sb/';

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

test('an island story hydrates, loading its scripts and styles from the subpath', async ({ page }) => {
  const missed = missedRequests(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-code-tabs--preact-hydrated&viewMode=story`);

  const yarnTab = page.getByRole('tab', { name: 'yarn' });

  // Astro drops `ssr` once the island has hydrated; a click before that is lost.
  await expect(page.locator('astro-island').filter({ has: yarnTab })).not.toHaveAttribute('ssr');
  await yarnTab.click();
  await expect(yarnTab).toHaveAttribute('aria-selected', 'true');
  expect(missed).toEqual([]);
});

test("a story's images and scoped CSS load from the subpath", async ({ page }) => {
  const missed = missedRequests(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-logo--default&viewMode=story`);
  await expect
    .poll(() => page.getByTestId('logo-image').evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);

  await page.goto(`${SUBPATH}iframe.html?id=astro-scoped-styles-imported-stylesheets--frontmatter-imports&viewMode=story`);
  await expect(page.getByTestId('imported-styles-card')).toHaveCSS('border-top-color', 'rgb(106, 27, 154)');
  expect(missed).toEqual([]);
});

// Astro inlines this story's small client script into the page, and its
// client-only island's CSS loads an image with url().
test("a client script's imported image and an island's url() image load from the subpath", async ({ page, request }) => {
  const missed = missedRequests(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-builtassets--default&viewMode=story`);
  await expect
    .poll(() => page.getByTestId('script-image').evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);

  const background = await page
    .getByTestId('background-card')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  const imageUrl = /url\("?([^")]+)"?\)/.exec(background)?.[1];

  expect(imageUrl).toContain('/sb/_astro/');
  expect((await request.get(imageUrl!)).status()).toBe(200);
  expect(missed).toEqual([]);
});

import { test, expect, type Page } from '@playwright/test';

// A Storybook served under a subpath, behind a proxy that strips it
// (scripts/subpath-proxy.mjs, started by playwright.config.ts). Every file a
// story loads has to come from under the subpath: the proxy answers 404
// anywhere else.
const SUBPATH = 'http://127.0.0.1:6009/sb/';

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

test('an island story hydrates, loading its scripts and styles from the subpath', async ({ page }) => {
  const outside = requestsOutsideSubpath(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-code-tabs--preact-hydrated&viewMode=story`);

  const yarnTab = page.getByRole('tab', { name: 'yarn' });

  await yarnTab.click();
  await expect(yarnTab).toHaveAttribute('aria-selected', 'true');
  expect(outside).toEqual([]);
});

test("a story's images and scoped CSS load from the subpath", async ({ page }) => {
  const outside = requestsOutsideSubpath(page);

  await page.goto(`${SUBPATH}iframe.html?id=astro-logo--default&viewMode=story`);
  await expect
    .poll(() => page.getByTestId('logo-image').evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);

  await page.goto(`${SUBPATH}iframe.html?id=astro-scoped-styles-imported-stylesheets--frontmatter-imports&viewMode=story`);
  await expect(page.getByTestId('imported-styles-card')).toHaveCSS('border-top-color', 'rgb(106, 27, 154)');
  expect(outside).toEqual([]);
});

// Astro inlines this story's small client script into the page, and its
// client-only island's CSS loads an image with url().
test("a client script's imported image and an island's url() image load from the subpath", async ({ page, request }) => {
  const outside = requestsOutsideSubpath(page);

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
  expect(outside).toEqual([]);
});

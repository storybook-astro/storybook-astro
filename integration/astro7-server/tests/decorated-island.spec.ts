import { test, expect } from '@playwright/test';

// A decorator, a React island and a CSS Module, rendered by the Astro-built
// render app.
test('decorated Astro story with a React island: decorator, styles and hydration', async ({ page }) => {
  await page.goto('/iframe.html?id=server-decorated-island--default&viewMode=story');

  const wrapper = page.getByTestId('decorator-wrapper');

  await expect(wrapper).toContainText('Story wrapper');
  // Wrapper.astro's scoped <style>: dashed indigo border.
  await expect(wrapper).toHaveCSS('border-top-style', 'dashed');

  const tabs = wrapper.getByTestId('astro-code-tabs');
  const tablist = tabs.getByRole('tablist');

  await expect(tablist).toBeVisible();
  // codeTabs.module.css: .installTabs has a 10px radius and a dark background.
  const island = tabs.locator('astro-island');

  await expect(island).toHaveCount(1);
  await expect(island).not.toHaveAttribute('ssr', /.*/);
  await expect(tablist.locator('xpath=ancestor::*[contains(@class, "installTabs")]')).toHaveCSS('border-top-left-radius', '10px');

  // Hydrated: clicking a tab selects it.
  const yarnTab = tablist.getByRole('tab', { name: 'yarn' });

  await yarnTab.click();
  await expect(yarnTab).toHaveAttribute('aria-selected', 'true');
});

// #136: a tsconfig `~/*` alias, resolved by the project's own Astro config.
test('story reaching a tsconfig alias renders', async ({ page }) => {
  await page.goto('/iframe.html?id=astro-aliasedimports--default&viewMode=story');

  await expect(page.getByText('aliased outer')).toBeVisible();
});

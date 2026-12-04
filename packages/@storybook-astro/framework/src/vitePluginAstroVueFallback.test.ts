import { describe, expect, test } from 'vitest';
import { vitePluginAstroVueFallback } from './vitePluginAstroVueFallback.ts';

type Hook = (id: string) => unknown;

const plugin = vitePluginAstroVueFallback();
const resolveId = plugin.resolveId as Hook;
const load = plugin.load as Hook;

describe("@astrojs/vue's app module in Storybook's SSR server", () => {
  // @astrojs/vue 6 and 7.0–7.1.2 import this name from server.js and client.js.
  test('is stubbed with a no-op setup', () => {
    const resolved = resolveId('virtual:astro:vue-app');

    expect(resolved).toBe('\0virtual:astro:vue-app');
    expect(load(resolved as string)).toEqual({ code: expect.stringContaining('export const setup = () => {}') });
  });
});

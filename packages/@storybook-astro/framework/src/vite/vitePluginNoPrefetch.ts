import type { Plugin } from 'vite';

const NO_PREFETCH_ID = '\0storybook-astro:no-prefetch';

/**
 * Storybook runs Astro with `prefetch` off, since a story's links lead nowhere,
 * and Astro then throws on an import of `astro:prefetch`. This answers the
 * import first, with a `prefetch()` that does nothing, so a component that
 * calls it still renders.
 */
export function vitePluginNoPrefetch(): Plugin {
  return {
    name: 'storybook-astro:no-prefetch',
    enforce: 'pre',
    resolveId(id) {
      return id === 'astro:prefetch' ? NO_PREFETCH_ID : null;
    },
    load(id) {
      return id === NO_PREFETCH_ID ? 'export function prefetch() {}' : null;
    }
  };
}

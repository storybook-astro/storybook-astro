import type { Plugin } from 'vite';

/**
 * A static Storybook has no server to fetch a server island from, and Astro
 * won't compile one without an adapter, so the static build renders each
 * `server:defer` component in place, at build time, instead of its fallback.
 */
export function vitePluginServerIslandsInPlace(): Plugin {
  return {
    name: 'storybook-astro:server-islands-in-place',
    enforce: 'pre',
    transform: {
      // Ahead of Astro's compiler, which is an `enforce: 'pre'` plugin too.
      order: 'pre',
      handler(code, id) {
        if (id.endsWith('.astro') && code.includes('server:defer')) {
          return { code: code.replace(/\sserver:defer(?=[\s/>])/g, ''), map: null };
        }
      }
    }
  };
}

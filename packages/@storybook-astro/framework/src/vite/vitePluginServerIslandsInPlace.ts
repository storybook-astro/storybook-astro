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
          // Only the directive in a tag, bare or `={true}`; the words in text
          // or a string outside a tag stay.
          return {
            code: code.replace(/(<[A-Za-z][^<>]*?)\sserver:defer(?:=\{\s*true\s*\})?(?=[\s/>])/g, '$1'),
            map: null
          };
        }
      }
    }
  };
}

import type { Plugin } from 'vite';

const VUE_APP_STUB = `
export const setup = () => {};
`;

const VUE_APP_ID = 'virtual:astro:vue-app';
const RESOLVED_VUE_APP_ID = '\0' + VUE_APP_ID;

/**
 * Provides fallback resolution for @astrojs/vue's virtual app module
 * (`virtual:astro:vue-app`) in Storybook's SSR Vite server.
 *
 * @astrojs/vue 6 and 7.0–7.1.2 import it from server.js and client.js to get a
 * setup function for configuring the Vue app instance. The Vite plugin that
 * normally creates this virtual module may not run in Storybook's SSR context,
 * so this plugin stubs it with a no-op setup function (the default behavior
 * when no appEntrypoint is configured).
 */
export function vitePluginAstroVueFallback(): Plugin {
  return {
    name: 'storybook-astro-vue-fallback',
    // Must run before vite:resolve to intercept virtual modules
    // before Vite tries to resolve them as Node package imports
    enforce: 'pre',

    resolveId(id) {
      if (id === VUE_APP_ID) {
        return RESOLVED_VUE_APP_ID;
      }
    },

    load(id) {
      if (id === RESOLVED_VUE_APP_ID) {
        return { code: VUE_APP_STUB };
      }
    }
  };
}

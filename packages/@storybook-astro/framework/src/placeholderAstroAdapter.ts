import type { AstroIntegration } from 'astro';

/**
 * Astro refuses to resolve a config for a project with actions
 * (`src/actions/index.ts`) unless it has an adapter (issue #437). Storybook's
 * own Vite servers and preview build never serve actions, so they only need
 * one to be there. This one does nothing, where the site's adapter would add
 * its Vite plugins and a deploy target to Storybook.
 */
export const placeholderAstroAdapter: AstroIntegration = {
  name: 'storybook-astro:placeholder-adapter',
  hooks: {}
};

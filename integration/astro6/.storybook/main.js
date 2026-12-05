import { fileURLToPath } from 'node:url';
import { dirname, relative } from 'node:path';
// This file has been automatically migrated to valid ESM format by Storybook.
import {
  react,
  solid,
  preact,
  vue,
  svelte,
  alpinejs
} from '@storybook-astro/framework/integrations';

/** @type { import('@storybook-astro/framework').StorybookConfig } */
const config = {
  stories: [
    '../src/**/*.mdx',
    '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)',
    relativeToConfig('@storybook-astro/components') + '/src/*.mdx',
    relativeToConfig('@storybook-astro/components') + '/src/**/*.stories.@(js|jsx|mjs|ts|tsx)'
  ],
  addons: [
    getAbsolutePath('@chromatic-com/storybook'),
    getAbsolutePath('@storybook/addon-docs'),
    getAbsolutePath('@storybook/addon-vitest')
  ],
  features: {
    // Move JSDoc/props extraction off the dev server into Storybook's docgen
    // worker. Opt-in on Storybook 10.x, where astro6 carries it under the
    // storybook-10 CI job so the provider stays exercised there. Storybook 11
    // ignores this flag.
    experimentalDocgenServer: true,
    // Storybook 11 turns the Docgen Server on by default; this keeps
    // extraction in the Vite plugin, so the builder path stays covered on 11.
    // Storybook 10.x reads only `experimentalDocgenServer`. astro7 covers the
    // Docgen Server default on Storybook 11 and the builder path on
    // Storybook 10 (docs/specs/docgen.md#design-decisions).
    docgenServer: false,
    // The components manifest (what @storybook/addon-mcp reads) is built from
    // the docgen worker's payloads; on together, the build fails unless the
    // framework names its docgen engine (issue #183).
    componentsManifest: true
  },
  framework: {
    name: '@storybook-astro/framework',
    options: {
      renderMode: 'static',
      storyRules: './.storybook/story-rules.ts',
      integrations: [
        react({
          include: ['**/react/**']
        }),
        solid({
          include: ['**/solid/**']
        }),
        preact({
          include: ['**/preact/**']
        }),
        vue(),
        svelte(),
        alpinejs({
          entrypoint: './.storybook/alpine-entrypoint.js'
        })
      ]
    }
  }
};

export default config;

function getAbsolutePath(value) {
  // eslint-disable-next-line n/no-unsupported-features/node-builtins
  return dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));
}

// `@storybook/addon-vitest` builds its test globs with `join(configDir, ...)`,
// which mangles an absolute story path into `.storybook/Users/...` and silently
// matches nothing. Resolving the package the portable way and then making the
// result relative to this config dir keeps both Storybook and the test runner
// pointed at the same files.
function relativeToConfig(value) {
  return relative(dirname(fileURLToPath(import.meta.url)), getAbsolutePath(value));
}

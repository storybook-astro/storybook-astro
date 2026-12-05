import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';
import { preact, react } from '@storybook-astro/framework/integrations';

const componentsRoot = getAbsolutePath('@storybook-astro/components');

/** @type { import('@storybook-astro/framework').StorybookConfig } */
const config = {
  stories: [
    '../src/stories/Overview.mdx',
    `${componentsRoot}/src/NpmWeeklyDownloads/astro/NpmWeeklyDownloads.stories.js`,
    `${componentsRoot}/src/GithubContributors/astro/GithubContributors.stories.js`,
    `${componentsRoot}/src/GithubStars/astro/GithubStars.stories.js`,
    // Component-level Astro decorator (docs/specs/decorators.md#static-prerender):
    // Wrapper.astro is only ever referenced from this story file, so it also
    // exercises the render page picking up a decorator-only component.
    `${componentsRoot}/src/Decorator/Decorator.stories.jsx`,
    '../src/components/**/*.stories.@(js|jsx)'
  ],
  addons: [getAbsolutePath('@storybook/addon-docs')],
  framework: {
    name: '@storybook-astro/framework',
    options: {
      renderMode: 'server',
      storyRules: './.storybook/story-rules.ts',
      server: {
        // The Astro adapter the render app is built with: Node by default,
        // Vercel for `yarn build:vercel`.
        adapter: process.env.STORYBOOK_ADAPTER === 'vercel' ? vercel() : node({ mode: 'standalone' }),
        authToken: process.env.STORYBOOK_ASTRO_SERVER_TOKEN,
        authHeader: process.env.STORYBOOK_ASTRO_SERVER_AUTH_HEADER
      },
      integrations: [
        react({
          include: ['**/react/**']
        }),
        preact({
          include: ['**/preact/**']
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

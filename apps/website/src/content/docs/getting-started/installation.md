---
title: Installation
description: Install Storybook Astro in your project.
---

Add Storybook to an existing Astro project. On Storybook 11, `npm create storybook` does the setup; on Storybook 10, follow the [manual steps](#storybook-10-install-by-hand).

## Storybook 11: `npm create storybook`

Storybook 11's `create-storybook` recognizes Astro projects. Run it from your project root:

```bash
npm create storybook@latest
```

Add `--yes` to accept the defaults without prompts.

### What it sets up

For an Astro project, the command:

- installs `storybook`, `@storybook/builder-vite` and `@storybook-astro/framework` as dev dependencies, plus the addons you pick (Docs and Accessibility by default). `@storybook-astro/framework` gets the version `latest`, which npm resolves to the newest release, so check that it installed 2.x;
- writes `.storybook/main.ts` with `stories` globs for `src`, your addons and `framework: "@storybook-astro/framework"`, written as a plain string, so it has no `options` object. Storybook Astro's defaults apply, and you add options as you need them;
- writes `.storybook/preview.ts` with `definePreview()` from `@storybook-astro/framework`, which sets the project up for CSF factories. Stories written the plain way, with a default-exported meta object, work as well;
- adds the `storybook` (`storybook dev -p 6006`) and `build-storybook` (`storybook build`) scripts to `package.json`;
- adds Storybook's skills for AI coding agents, and a Storybook section in `AGENTS.md`.

It adds no example stories for Astro, and none of the framework options below.

### What to add afterwards

**A first story.** Create a `.stories.jsx` file next to a component, as in [Story Basics](/writing-stories/):

```jsx
// src/components/Button/Button.stories.jsx
import Button from './Button.astro';

export default {
  title: 'Components/Button',
  component: Button,
};

export const Default = {
  args: { label: 'Click me' },
};
```

**Integrations for UI framework components.** If your stories render React, Vue, Svelte, Preact, Solid or Alpine.js components, add their [integrations](/reference/configuration/#integrations) to `framework.options`, with recursive `include` globs for frameworks that share a file extension, and install the [integration packages](#optional-framework-integration-packages). Change the `framework` string into an object to do it:

```ts
// .storybook/main.ts
import { defineMain } from '@storybook-astro/framework/node';
import { react, vue } from '@storybook-astro/framework/integrations';

export default defineMain({
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-docs'],
  framework: {
    name: '@storybook-astro/framework',
    options: {
      integrations: [react({ include: ['**/react/**'] }), vue()],
    },
  },
});
```

Then continue with [Optional: server mode](#optional-server-mode) if you want it, and run `npm run storybook`. [Configuration](/getting-started/configuration/) covers the other options you can add to the files init wrote.

## Storybook 10: install by hand

Storybook 10's `create-storybook` doesn't recognize Astro, so set the project up yourself. These steps also work on Storybook 11.

### Install core packages

```bash
npm install -D storybook @storybook/builder-vite @storybook-astro/framework
```

:::tip[On Astro 5?]
Storybook Astro 2.x supports Astro 6 and 7. For an Astro 5 project, install 1.x instead: `npm install -D @storybook-astro/framework@1`. See [Storybook Astro 1.x](/getting-started/requirements/#storybook-astro-1x).
:::

## Optional: framework integration packages

To use non-Astro framework components (React, Vue, Svelte, etc.) in your stories, also install the corresponding Astro integrations and Storybook renderers. They are optional peer dependencies, so npm doesn't install them for you, and `storybook build` fails without them:

```bash
# React
npm install --save-dev @astrojs/react @storybook/react @vitejs/plugin-react react react-dom

# Vue
npm install --save-dev @astrojs/vue @storybook/vue3 @vitejs/plugin-vue vue

# Svelte
npm install --save-dev @astrojs/svelte @storybook/svelte @sveltejs/vite-plugin-svelte svelte

# Preact
npm install --save-dev @astrojs/preact @storybook/preact @preact/preset-vite preact

# Solid
npm install --save-dev @astrojs/solid-js storybook-solidjs-vite vite-plugin-solid solid-js

# Alpine.js
npm install --save-dev @astrojs/alpinejs alpinejs
```

See the [Framework Components](/writing-stories/framework-components/) page for how to configure and use these in stories.

## Optional: server mode

To build Storybook with [`renderMode: 'server'`](/reference/configuration/#rendermode), which renders Astro stories on request so their Controls stay live, also install the Astro adapter you deploy with, at the version that matches your Astro, such as `@astrojs/node`:

```bash
npm install -D @astrojs/node
```

Pass it as [`server.adapter`](/reference/configuration/#server). Static builds, the default, need no adapter.

On Storybook 10, proceed to [Configuration](/getting-started/configuration/) to set up your Storybook config files.

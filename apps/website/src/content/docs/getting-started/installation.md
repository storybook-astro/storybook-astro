---
title: Installation
description: Install Storybook Astro in your project.
---

Add Storybook to an existing Astro project.

## Install core packages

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

Next, proceed to [Configuration](/getting-started/configuration/) to set up your Storybook config files.

---
title: Framework Components
description: Write stories for React, Vue, Svelte, and other framework components.
---

For non-Astro framework components (React, Vue, Svelte, etc.), stories work the same way as in standard Storybook — no special slot handling is needed. Framework components use their native props and children.

## Example: React component

```jsx
// Counter.stories.js
import Counter from './Counter.jsx';

export default {
  title: 'React/Counter',
  component: Counter,
};

export const Default = {};

export const StartAt10 = {
  args: {
    initialCount: 10,
  },
};
```

## Setting `parameters.renderer`

Framework component stories must set `parameters.renderer` to the name of the integration that renders them — `'react'`, `'vue'`, `'svelte'`, `'preact'` or `'solid'`:

```jsx
export default {
  title: 'React/MyComponent',
  component: MyComponent,
  parameters: {
    renderer: 'react',
  },
};
```

This tells the Storybook Astro renderer to delegate rendering to the specified framework renderer instead of rendering the story on Astro's server.

## Configuring integrations

Storybook uses the UI framework integrations in your `astro.config`, with their `include` and `exclude` options, so a project whose site already renders these components needs no setup. A story that sets `parameters.renderer` also needs that framework's Storybook renderer installed (`@storybook/react`, `@storybook/vue3`, `@storybook/svelte`, `@storybook/preact` or `storybook-solidjs-vite`); without it, the story fails with a message naming the package.

To give Storybook different options than your site, list integrations in `.storybook/main.js`. An integration listed there overrides the `astro.config` one for the same framework:

```javascript
import { react, vue, svelte, preact, solid, alpinejs } from '@storybook-astro/framework/integrations';

export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      integrations: [
        react({ include: ['**/react/**'] }),
        vue(),
        svelte(),
        preact({ include: ['**/preact/**'] }),
        solid({ include: ['**/solid/**'] }),
        alpinejs({ entrypoint: './.storybook/alpine-entrypoint.js' }),
      ],
    },
  },
};
```

:::note
The `include` patterns use recursive globs (`**`) to match components in nested directories (e.g. `solid/Counter/Counter.tsx`). A non-recursive glob like `**/solid/*` would fail to match files in subdirectories, causing them to be compiled by the wrong framework plugin.
:::

## How framework delegation works

When a story specifies `parameters.renderer`, the Storybook Astro renderer delegates directly to the framework-specific `renderToCanvas` function — Astro's server rendering is bypassed entirely. This means framework components behave exactly as they would in a native Storybook setup for that framework.

See [Framework Integration](/how-it-works/framework-integration/) for the full technical details.

---
title: Framework Integration
description: How Storybook Astro lets Astro and UI framework components work together.
---

Storybook Astro supports rendering components from React, Vue, Svelte, Preact, Solid, and Alpine.js alongside native Astro components. Each framework is handled by an integration adapter.

## Integration architecture

Each integration is a class that implements `Integration` (the abstract class in `integrations/base.ts`):

- **`name`** — The key stories use in `parameters.renderer` (e.g. `'react'`)
- **`dependencies`** — The packages the integration needs installed
- **`options`** — Passed to the Astro integration, which adds the framework's Vite plugins (`include`/`exclude` choose which files they compile)
- **`renderer`** — The Astro renderer's server and client entrypoints (e.g. `@astrojs/react/server.js`)
- **`storybookEntryPreview`** — The Storybook renderer's preview entry (e.g. `@storybook/react/entry-preview`), for stories that delegate to it
- **`resolveClient(moduleName)`** — Maps the Astro renderer's client module to a browser URL
- **`loadIntegration(resolveFrom)`** — Loads the Astro integration (e.g. `@astrojs/react`) from your project and calls it with `options`

Integration files live in `packages/@storybook-astro/framework/src/integrations/`.

## The `include` pattern

Most integrations accept an `include` option — a glob pattern that tells Vite which files to process with the framework's compiler:

```javascript
react({ include: ['**/react/**'] })
solid({ include: ['**/solid/**'] })
```

:::caution
Use recursive globs (`**`) in `include` patterns. A non-recursive glob like `**/solid/*` won't match files in subdirectories (e.g. `solid/Counter/Counter.tsx`), causing them to be compiled by the wrong framework plugin. This can result in blank renders or React element errors in other frameworks.
:::

## How delegation works

When a story sets `parameters.renderer`, the render pipeline changes:

1. The renderer (`render.tsx`) checks `parameters.renderer` on the story
2. Instead of rendering the story on Astro's server, it delegates to the specified framework's `renderToCanvas` function
3. The framework renderer manages its own reactive root and lifecycle
4. `storyFn()` is called *after* delegation — this ordering is critical for frameworks like Solid that manage their own reactive roots
5. The teardown the framework returns goes back to Storybook, so the story is unmounted, and its effects clean up, when Storybook removes it: on navigation, on a remount, and when a Docs page closes. A teardown only unmounts while the canvas still holds that story, so a Docs story block's late teardown leaves a newer story alone. A framework story is also unmounted before a story of another framework or an Astro story renders into its canvas, and before a remount. If its cleanup throws, the error is logged to the console and the next story still renders. Preact's renderer returns no teardown, so a Preact story stays mounted until another Preact story renders into its canvas. A story of another framework or an Astro story clears its DOM but doesn't unmount it

## Virtual modules

The framework integration system uses two virtual modules:

- **`virtual:astro-container-renderers`** — Provides an `addRenderers` function to register framework renderers with the Astro Container
- **`virtual:storybook-renderer-fallback`** — Provides framework renderers for client-side delegation

## Adding a new framework

To add a new framework integration:

1. Create an integration file in `packages/@storybook-astro/framework/src/integrations/`
2. Implement `Integration` (see the list above)
3. Export a factory function in `integrations/index.ts`, and add the framework to `FRAMEWORKS` in `integrations/astroConfigIntegrations.ts` so Storybook picks it up from `astro.config`
4. Add the framework's packages to the framework `package.json` as optional `peerDependencies`
5. Add example components, and register the integration in the `integration/astro6` and `integration/astro7` example apps with recursive `include` globs

See the existing integrations (e.g. `react.ts`, `vue.ts`) for reference implementations.

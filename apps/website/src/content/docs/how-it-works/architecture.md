---
title: Architecture
description: How the Storybook Astro framework is structured internally.
---

Storybook Astro consists of two packages that work together to render Astro components in Storybook.

## Two-package system

### `@storybook-astro/framework` (Server/Framework)

The core framework implementation that integrates Astro with Storybook's build system:

- **Vite Plugin Integration** — Configures Vite to handle `.astro` components during the Storybook build
- **Dev Render Handler** — In `storybook dev`, sets up an Astro Container that renders components server-side on demand
- **Build Apps** — In `storybook build`, generates an Astro app and builds it with `astro build`: static mode pre-renders each story with it, server mode deploys it with your Astro adapter
- **Framework Integrations** — Manages UI framework renderers so Astro and framework components can be rendered in the same Storybook
- **Module Resolution** — Handles special module resolution for Astro's runtime

**Key files:**
- `src/preset.ts` — Storybook framework configuration and Vite setup
- `src/middleware.ts` — Astro Container setup (dev), includes `patchCreateAstroCompat` for compiler bridging
- `src/astroRenderHandler.ts` — The dev render handler: resolves a request's slots and decorator tree and renders it with the Container
- `src/integrations/` — Integration adapters for each supported framework
- `src/viteStorybookAstroMiddlewarePlugin.ts` — Vite plugin for handling render requests (dev)
- `src/serverApp/` — The Astro apps `storybook build` generates and builds with `astro build`: server mode's render app (`build.ts`, with the render API in `renderApi.ts`) and static mode's prerender (`staticApp.ts`). Both resolve a request in `storyTree.ts`
- `src/vitePluginAstroComponentMarker.ts` — Patches Astro's client-side `.astro` stubs (Astro 6+ and Astro 7's Rust compiler)
- `src/vitePluginAstroFonts.ts` — Resolves Astro's Font Provider API in Storybook's SSR context
- `src/manager.tsx` — The [Astro panel](/guides/astro-panel/) in the Storybook UI
- `src/portable-stories.ts` — `composeStories`/`composeStory` for testing

### `@storybook-astro/renderer` (Client)

> This package is automatically installed as a dependency of `@storybook-astro/framework` — no separate installation is needed.

The client-side rendering package that manages how components display in Storybook's preview:

- **Render Function** — Determines how to render different component types
- **Communication Layer** — Gets each Astro story's HTML: over Vite's HMR channel in dev, from the render API (`api/render`) in server builds, or from the build's pre-rendered HTML in static builds
- **Fallback Rendering** — Delegates to framework-specific renderers when `parameters.renderer` is specified
- **Style Management** — Keeps server-rendered stylesheet links in the iframe head. In dev and static builds, Astro's scoped styles and the stylesheets imported by the components a story renders (and the modules they import) arrive next to the rendered HTML, and the renderer keeps them in the iframe head as `<style>` elements until Storybook removes the story. Stories that ship the same CSS share one copy, which stays until the last story using it is removed
- **Script Execution** — Manages client-side scripts and hydration

**Key files:**
- `src/render.tsx` — Main rendering logic and Canvas integration
- `src/storyStyles.ts` — Puts each story's scoped CSS and imported stylesheets in the iframe head and removes it, with the story's markup, when Storybook removes the story, keeping CSS another story on the page still uses
- `src/renderInfo.ts` — Describes each render for the [Astro panel](/guides/astro-panel/): its HTML, islands and stylesheets
- `src/decorators.ts` — Composes a story's decorators into one tree, sent with the render request
- `src/preset.ts` — Client-side preview annotations

## Data flow

### Astro components (server-side rendered)

In dev:

```
Story File (.stories.jsx)
    ↓
@storybook-astro/renderer (decorators.ts)
    ↓ [composes the story's decorators into one tree]
@storybook-astro/renderer (render.tsx)
    ↓ [detects isAstroComponentFactory flag]
    ↓ [sends one render request via Vite HMR, with the decorator tree]
@storybook-astro/framework (middleware.ts → astroRenderHandler.ts)
    ↓ [patchCreateAstroCompat wraps component]
    ↓ [resolves slots and decorators; Astro Container API renders to HTML]
@storybook-astro/renderer (render.tsx)
    ↓ [injects HTML into canvas]
    ↓ [puts the scoped CSS and imported stylesheets, sent next to the HTML, in the iframe head; executes client scripts]
Storybook Canvas (rendered component)
```

In builds, the request is the same, but an Astro app built with `astro build` renders it: in static builds, once per story at build time (see [Static Builds](/how-it-works/static-builds/)); in server builds, on request, through the render API at `api/render` (see [`renderMode`](/reference/configuration/#rendermode)). Both resolve the request in `serverApp/storyTree.ts`.

### Framework components (delegated)

```
Story File (.stories.jsx)
    ↓
@storybook-astro/renderer (render.tsx)
    ↓ [checks parameters.renderer]
    ↓ [delegates to framework renderToCanvas BEFORE calling storyFn()]
Framework Renderer (e.g. @storybook/react-vite)
    ↓ [manages its own reactive root]
Storybook Canvas (rendered component)
```

## Component detection

Astro components are identified by the `isAstroComponentFactory` flag:

```typescript
if (Component.isAstroComponentFactory) {
  // Route to server-side rendering via Astro Container
}
```

Since Astro 6, the client-side Vite transform no longer sets this flag (Astro 7's Rust compiler behaves the same way). The `vitePluginAstroComponentMarker` plugin patches the stub to restore it. See [Version Compatibility](/how-it-works/version-compatibility/) for details.

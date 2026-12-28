---
title: Dev Mode Rendering
description: How Storybook Astro renders components during development.
---

In dev mode (`storybook dev`), Astro components are rendered on-demand through a request cycle between the browser and the Vite dev server.

## Step-by-step flow

1. **Story definition** — Stories import Astro components and define variations with different props and slots.

2. **Component detection** — The renderer checks imported components for the `isAstroComponentFactory` flag to identify Astro components.

3. **Server rendering** — When an Astro component is detected, a render request is sent to the Vite dev server middleware via HMR (Hot Module Replacement). If the render takes longer than 200 ms, the canvas shows "Rendering story…", in place of an emptied canvas or over the story it still shows. When Storybook tears a story down, the canvas keeps its height until the next render writes its markup or fails, so the content below it doesn't collapse in between. If you leave a story while it's still rendering, the renderer stops waiting and drops the response when it arrives. The server still finishes that render.

4. **Container rendering** — The middleware's render handler (`astroRenderHandler.ts`) resolves the request's slots and decorators and renders them with Astro's Container API. The `patchCreateAstroCompat` wrapper bridges the Astro compiler v2/v3 calling convention difference.

5. **HTML injection** — The rendered HTML is sent back to the client, with the story's CSS next to it, and injected into Storybook's canvas.

6. **Hydration** — Client-side scripts are re-executed to add interactivity. This handles framework islands (e.g. React components inside Astro with `client:load`) and Alpine.js directives.

7. **Style application** — The story's CSS is the scoped CSS Astro compiled for every component the story rendered, so styles are scoped the way Astro scopes them, and the stylesheets imported by those components and the modules they import, as an Astro page ships them. The renderer adds one `<style>` element per `<style>` block or stylesheet to the preview's `<head>` before injecting the HTML, and removes them, along with the story's markup, when Storybook removes the story. Stories that ship the same CSS, such as a Docs page's stories, share one copy of it, which stays until the last story using it is removed.

8. **Framework delegation** — For non-Astro framework components (React, Solid, Vue, etc.), the renderer delegates directly to the framework-specific `renderToCanvas` *before* calling `storyFn()`. This ordering is critical — it lets reactive frameworks like Solid manage their own rendering lifecycle without orphaned effects.

9. **HMR updates** — Changes to components, and to the stylesheets their frontmatter imports, trigger re-renders: Vite updates the component's stub (`vitePluginAstroComponentMarker`), which also tracks its child components and frontmatter stylesheets, and the story renders again.

## The Vite HMR channel

Communication between the browser and server uses Vite's built-in HMR channel:

- **Client side** (`renderer-dev.ts`, called from `render.tsx`): Sends `astro:render:request` events with the component module ID, props, slots and, for a decorated story, its decorator tree
- **Server side** (`viteStorybookAstroMiddlewarePlugin.ts`): Listens for requests, invokes the Container API, and responds with `astro:render:response` containing the rendered HTML, the story's stylesheets and how long the render took, which the [Astro panel](/guides/astro-panel/) shows

This approach avoids additional HTTP endpoints and reuses Vite's existing WebSocket connection.

---
title: Static Builds
description: How Storybook Astro pre-renders Astro components at build time.
---

Astro components render on a server, so static builds (`storybook build`, `renderMode: 'static'`) render every Astro story once, at build time, with a real `astro build`.

## How it works

1. **Composing** — After the preview build, the framework loads each story file and `.storybook/preview.*` under Node and composes every Astro story with its args, slots and decorators (a story written with CSF4's `meta.story()` renders without its decorators), into the same render request the browser would send in dev.

2. **The Astro build** — It generates a small Astro app with one page for each set of components stories render (the story's component and the components in its args, slots and decorators), so a story ships only the styles and scripts of what it renders. Each page uses `getStaticPaths` to write one HTML file per story. `astro build` builds it with your project's `astro.config` and `output: 'static'`, so Astro compiles, scopes and bundles each story's styles, `<script>`s, islands, images and fonts as it would for a page of your site. Your site's `src/pages` aren't built. Each story renders inside its [story rules](/reference/configuration/#storyrules), with their module mocks, one story at a time; the module mock limits of server builds apply.

3. **The story HTML** — Each story's HTML goes into `astro-prerendered-stories.json`. The CSS of its stylesheets goes next to it, and the renderer adds it to the iframe `<head>` as `<style>` elements and removes it with the story. `<Font>`'s CSS is left out for the families the head already defines, and its `/_astro/` URLs are made relative, so a Storybook served under a subpath loads them. A built script loads the files it needs (a `?url` import, a dynamic import's preloads) from the Storybook folder `iframe.html` is in, and a built stylesheet's `url()` is relative to the stylesheet, so those load under a subpath too. An image a client script imports as an object (`logo.src`), a root-relative path to a `public/` file (`/logo.svg`, `url(/fonts/a.woff2)`) and a URL built from `import.meta.env.BASE_URL` still point at the root of the host. Astro's `_astro/` files are copied into `storybook-static`.

4. **Client Runtime** — At runtime, the static renderer looks the story up in `astro-prerendered-stories.json` and injects its HTML and CSS instead of calling a server.

## Limitations

:::caution
Astro component stories are rendered with the args each story sets, at build time. Changing args via the Controls panel has no effect in static builds. For Controls that re-render Astro stories in a deployed Storybook, use [server mode](/reference/configuration/#rendermode).
:::

- **No interactive Controls** — Since Astro components are pre-rendered at build time, the Controls panel cannot re-render them with different args. This only affects Astro components — framework component stories (React, Vue, etc.) remain fully interactive. In static builds, the package automatically disables all control inputs for Astro stories and shows an **ℹ️ Astro** info row in the Controls table so viewers understand why. No configuration is needed.
- **Server islands render in place** — A static Storybook has no server to fetch a `server:defer` component from, so it renders at build time, in place of its fallback.
- **`/_astro/` in story text** — A static build makes the story's `/_astro/` URLs relative (`./_astro/`), so a Storybook served under a subpath finds them. Text in a story that reads `/_astro/`, such as a code sample, changes the same way.
- **No story-level component override** — Stories that override the meta-level `component` are not pre-rendered.
- **Dev mode and server builds unaffected** — In `storybook dev` and in server builds (`renderMode: 'server'`), Astro components render on request and Controls work as expected.


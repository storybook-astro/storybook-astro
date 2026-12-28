---
title: Version Compatibility
description: Supported Astro, Storybook, and Vite versions, and the compatibility layers that keep Storybook Astro working across Astro releases.
---

Storybook Astro tracks Astro's major releases and includes a small set of compatibility layers that absorb the differences between Astro versions, so the same framework package renders Astro 6 and 7 components consistently. Astro 5 projects stay on [Storybook Astro 1.x](/getting-started/requirements/#storybook-astro-1x).

## Supported versions

The [version support policy](/reference/version-support/) says how long each version is supported.

| Tool | Supported |
| --- | --- |
| **Astro** | 6.x or 7.x |
| **Storybook** | 10.x or 11.x |
| **Vite** | 7.x (Astro 6) or 8.x (Astro 7) |
| **Node.js** | 22.19.0+ or 24+ (Storybook 10 needs 22.19.0+, and recent Astro 7 releases need 22.23.4+) |

Each supported Astro major has a matching integration example in the repository (`integration/astro6`, `integration/astro7`) plus a server-render variant, and every release is smoke-tested against both majors. A weekly CI job also runs the test suites against the newest release of each major, so new Astro minors are checked as they ship.

### What changed in Astro 7

Astro 7 makes the Rust-based compiler the default (replacing the Go compiler) and upgrades to Vite 8 (with the Rolldown bundler). Both changes are handled transparently:

- The client-side `.astro` stub still throws the same "Astro components cannot be used in the browser" error the component marker keys off of, so component detection is unchanged (see layer 1 below).
- Vite 8 moves dependency-optimizer options from `esbuildOptions` to `rolldownOptions`; the framework writes whichever key the running Vite uses.

No configuration changes are required to move an existing Storybook Astro setup from Astro 6 to Astro 7.

## Compatibility layers

These layers live in `@storybook-astro/framework`. Each one solves a specific mismatch between what Astro emits and what Storybook's preview needs.

### 1. Component detection — `vitePluginAstroComponentMarker`

**Problem:** Since Astro 6, the client-side Vite transform of `.astro` files produces a stub that throws "Astro components cannot be used in the browser" — without setting the `isAstroComponentFactory` marker that the renderer uses to identify Astro components. Astro 7's Rust compiler emits the same stub.

**Solution:** A post-transform Vite plugin detects the stub pattern and replaces it with a version that sets `isAstroComponentFactory = true` and preserves the `moduleId` for the server render request. The single detection string covers Astro 6 and 7.

### 2. Props passing — `patchCreateAstroCompat`

**Problem:** Some Astro compiler outputs generate `result.createAstro($$Astro, $$props, $$slots)` (3 args) while the runtime expects `result.createAstro($$props, $$slots)` (2 args). When those disagree, `$$Astro` is captured as "props" and the real props are lost.

**Solution:** `patchCreateAstroCompat()` wraps the component factory and intercepts `createAstro` calls. It inspects the argument count at runtime and strips the leading `$$Astro` argument only when the runtime does not expect it, so it adapts to whichever calling convention the compiler produces.

### 3. Scoped CSS — `lib/componentStyles.ts`

**Problem:** The client-side transform no longer includes `<style>` block imports, so Storybook's preview iframe receives the component stub but none of the scoped CSS. Astro versions also disagree on how to scope some selectors: Astro 7's compiler scopes nested selectors, while Astro 6 scopes only the top-level one. Rewriting the CSS by hand can't match every version.

**Solution:** In dev, every render goes through Astro's SSR Vite server, which compiles each component it loads, including a style sub-module for each `<style>` block (`Component.astro?astro&type=style&index=N&lang.css`). After a render, the framework walks that server's module graph from every component the story loaded and collects each style sub-module and the stylesheets imported by those components and the modules they import (`import './card.css'`, Sass, CSS Modules, Vue and Svelte style blocks, plugin virtual stylesheets), as an Astro page ships them. A plugin records the CSS the server compiled for each one while rendering, as Astro 7's dev server does, and the framework sends that CSS next to the HTML, one entry per block or stylesheet. The preview adds each one to its `<head>` as a `<style>` element, the way Astro's dev server ships them. Decorators' styles come before the story's, as a layout's come before a page's. The CSS carries the same scope as the markup (the `data-astro-cid-*` attribute, or the `astro-*` class with `scopedStyleStrategy: 'class'` or `'where'`) and is scoped the way the installed Astro compiler scopes it.

Preprocessed blocks such as `<style lang="scss">` work the same way: Astro compiles them with the project's own preprocessor (`sass` for SCSS) before scoping.

The SSR server reads integrations, `fonts`, `vite.plugins`, `scopedStyleStrategy` and `compressHTML` from `astro.config.*`. Builds don't use it: server and static builds render through an Astro app built by `astro build`, so Astro ships each story's CSS as it does for a page. Builds use your whole `astro.config` except the settings Storybook controls: where and how the app is built (`srcDir`, `outDir`, `publicDir`, `output`, `adapter`, `build.assets`, `build.assetsPrefix`, `build.client`, `build.server` and `build.serverEntry`, plus `build.format` and `build.concurrency` in static builds, and `vite.experimental.renderBuiltUrl`), how it's served (`base`, `trailingSlash`, `redirects`, and `i18n` apart from its locales and default locale), `devToolbar`, `prefetch`, `session` in server builds, and `image.service`, which Storybook replaces with a passthrough service. In dev, other options, for example `markdown`, aren't read, so a component that depends on one can render differently than on a real page. The [Styling guide](/guides/styling/) lists what is picked up.

CSS Modules in framework components (React, Preact, Solid, …) need their class names to match between the server-rendered HTML and the stylesheet the browser loads. Since Astro 7.4, Astro's dev-server config names CSS Module classes with a path-based hash, while builds keep Vite's default naming. Dev ships each CSS Module as its SSR server compiled it for the render, and builds get both from the same `astro build`, so class names match the markup whatever naming the project configures.

### 4. Fonts — `vitePluginAstroFonts`

**Problem:** Astro's Font Provider API (`astro:assets/fonts`) depends on font-related virtual modules that are not wired up in Storybook's SSR Vite server, so font CSS variables would be missing.

**Solution:** `vitePluginAstroFonts` resolves the Font Provider API in Storybook's SSR context and auto-loads the font families declared in your `astro.config.*`, exposing their CSS variables to rendered components. No mirror into `.storybook/main.js` is required. Since Astro 7.4, providers make their API requests through a `fetch` function passed to `init()`, which the plugin supplies.

### 5. Framework renderer delegation — `render.tsx`

**Problem:** Calling `storyFn()` before delegating to a framework renderer creates orphaned reactive effects for frameworks like Solid that manage their own rendering lifecycle.

**Solution:** `renderToCanvas()` delegates to framework-specific renderers *before* calling `storyFn()`, letting each framework manage its own reactive root without interference.

### 6. Image service injection — `astroImageService.ts`

**Problem:** Astro's `getConfiguredImageService()` calls `import("virtual:image-service")` to load the configured service. Under Vite's module runner this dynamic import fails with `InvalidImageService` on some versions (Astro 6 on Vite 7), and Astro's default services route through `/_image?href=...` URLs the Storybook dev server does not serve.

**Solution:** Storybook uses its own image service, whose `getURL()` returns the `/@fs/...` Vite URL from the `ImageMetadata` object, which Vite serves as a static asset in the browser. Static and server builds set the same service as `image.service` in the Astro app they build. Static builds also import a story's image args, so Astro's build emits them into `_astro/`; server builds use the images Storybook's preview build emitted into `assets/`. In dev, it is installed two ways, because Astro changed how it looks the service up:

- **Astro 6 through 7.3** check `globalThis.astroAsset.imageService` before the dynamic import, so the render pipeline sets that global and the import never runs.
- **Astro 7.4+** ignore the global and only load the service through `virtual:image-service`. The Storybook SSR servers and the Vitest config pass the same service as `image.service.entrypoint` (`@storybook-astro/framework/image-service`), so that import loads it.

### 7. CJS module interop — `cjsInteropPlugin`

**Problem:** Vite's ESM module runner cannot evaluate raw CommonJS modules (e.g. `cssesc`, `cookie`, `react`), and several Astro runtime dependencies are still CJS.

**Solution:** `cjsInteropPlugin()` (from `@storybook-astro/framework/vitest`) auto-detects CJS modules and wraps them with ESM-compatible shims providing `module`, `exports`, `require`, `__dirname`, and `__filename`. It also redirects bare package imports to ESM entry points when available.

### 8. Loading `astro/config` in tests — `importAstroConfig`

**Problem:** Component tests build their Astro renderers from `astro/config`'s `getViteConfig`. Since Astro 7.4.9, a markdown plugin that `getViteConfig` loads calls `import.meta.resolve` as soon as it loads, which Vitest's module runner doesn't support, so `renderStory` started without the framework renderers and every story with a React, Vue, Svelte or other framework component failed with `NoMatchingRenderer`.

**Solution:** The framework loads `astro/config` with Node's own `require` (Node's `require(esm)` support), outside Vitest's module runner. It falls back to `import()` only where Node can't require the module: a module with top-level await, or a module that an `import()` is already loading. Under Vitest that fallback still fails on Astro 7.4.9+.

### 9. The build render apps — `serverApp/`

**Problem:** Builds have to render any story, with any args, slots and decorators, and ship the styles, scripts and islands an Astro page would: once per story in static builds, on request in server builds.

**Solution:** `storybook build` generates an Astro app and builds it with `astro build` and your `astro.config`: one page per set of components in static mode, one page per story file plus the render API and your Astro adapter in server mode. A page renders the request's component tree with `renderComponent` and `renderTemplate` from `astro/runtime/server`, which Astro 7.4.10+ marks as internal, and server mode's render API passes the request to the page through `Astro.locals` and a rewrite. If Astro moves those exports, builds break; if it stops keeping `locals` across a rewrite, server builds break. Astro's public `@astrojs/runtime` may replace them once it's stable.

### 10. Vite 7 and Vite 8 — `vitePluginAstroOptimizeDeps`, `vitePluginSkipNativeReactRefresh`

**Problem:** Vite 8 (Rolldown) reads dependency-optimizer options from `rolldownOptions`, Vite 7 from `esbuildOptions`, and in a monorepo the Vite that runs Storybook can differ from the one the project resolves. `@vitejs/plugin-react` can also hand a plain Vite 7 a refresh wrapper only Vite 8 can run.

**Solution:** The framework reads the running Vite from Vite itself and writes the optimizer key it uses. When a project on plain Vite 7 has a `@vitejs/plugin-react` that picks up a Vite 8 hoisted elsewhere in a monorepo, it leaves Vite 8's React refresh wrapper out, so that project loses React Fast Refresh in Storybook. Other Vite 7 projects, and every Vite 8 project, keep Fast Refresh.

### 11. Actions, MDX and prefetching — `placeholderAstroAdapter`, `vitePluginAstro`

**Problem:** Some projects have settings that don't work in Storybook's own Vite servers. Astro refuses to start for a project with actions and no adapter. `@astrojs/mdx`, which Starlight adds too, compiles the `.mdx` docs pages that `@storybook/addon-docs` also compiles. Starlight also turns on Astro's prefetch script, which expects a real site.

**Solution:** In dev, component tests and the preview build, the framework gives Astro an adapter that does nothing instead of loading your site's (a test config's `astroConfigFile` can still set its own). With `@storybook/addon-docs`, the preview leaves `@astrojs/mdx`'s plugins out, so only the addon compiles docs pages. `prefetch` is always off, and importing `prefetch()` from `astro:prefetch` gives a function that does nothing.

## Future outlook

These layers can be simplified or removed as Astro evolves:

- **Component marker** — can be removed if a future Astro reintroduces `isAstroComponentFactory` in client-side transforms.
- **Props patching** — can be removed once every supported compiler matches the runtime calling convention.
- **Fonts** — can be simplified if Astro's font plugin handles the Storybook SSR context directly.
- **Image service injection** — the global can be dropped along with support for Astro versions below 7.4, leaving only the `image.service.entrypoint` config.
- **CJS interop** — will shrink as dependencies migrate to ESM.
- **`astro/config` loading** — the `require` path can go if Astro stops calling `import.meta.resolve` while `astro/config` loads, or Vitest's module runner supports it.
- **Build render apps** — the internal runtime imports and the page rewrite can be replaced by `@astrojs/runtime`'s public API once it's stable.

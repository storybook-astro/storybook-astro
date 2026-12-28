# AGENTS.md - AI Development Guide

This document provides guidance for AI assistants working on the `@storybook-astro/framework` project. It covers architecture, conventions, and common development tasks.

## Project Overview

**Goal**: Enable Astro components to work in Storybook by implementing a custom Storybook framework integration.

**Status**: Experimental - not production-ready

**Key Technologies**:
- Astro 6 and 7 (using Container API for SSR). Astro 5 is supported only on 1.x
- Storybook 10 and 11. The integration apps and CI run on 11; the `storybook-10` CI job runs astro6, astro7 and their server apps again on the Storybook 10.6 versions pinned in `scripts/storybook-10-versions.json`
- Vite 7 (Astro 6) and 8 (Astro 7, Rolldown)
- TypeScript/JavaScript (ES modules only)
- Multiple UI framework integrations (React, Vue, Svelte, Preact, Solid, Alpine.js)

## Architecture

### Two-Package System

#### 1. `packages/@storybook-astro/framework` (Server/Framework)
**Purpose**: Storybook framework definition and server-side rendering

**Key Responsibilities**:
- Configure Vite to handle Astro components
- Set up Astro Container for server-side rendering
- Manage framework integrations (React, Vue, etc.)
- Handle module resolution for Astro runtime

**Important Files**:
- `src/preset.ts` - Framework configuration, exports `viteFinal` and `core` config
- `src/middleware.ts` - Creates Astro Container, exports `handlerFactory`, includes `patchCreateAstroCompat` for Astro compiler v2/v3 bridging
- `src/astroRenderHandler.ts` - `createAstroRenderHandler`, the handler `handlerFactory` (dev) calls into. Server and static builds don't use it: their Astro apps resolve the same request in `serverApp/storyTree.ts`. Resolves slot trees (`reconstructSlots`) and, when a render request carries a decorator tree (`node`), resolves it the same way via `renderDecoratedRoot`
- `src/viteStorybookAstroMiddlewarePlugin.ts` - Vite plugin that handles render requests via HMR
- `src/vitePluginAstroComponentMarker.ts` - Patches Astro's client-side `.astro` stubs (Astro 6+ and Astro 7's Rust compiler) to set `isAstroComponentFactory`. In dev it also re-imports child `.astro` files and the component's frontmatter stylesheets (with `?raw`, so they aren't injected twice) so editing either reruns the story
- `src/lib/componentStyles.ts` - Collects the scoped CSS Astro compiled for every component a render loaded, and the stylesheets imported by those components and the modules they import (as an Astro page ships them). The render handler returns it next to the HTML, as the response's `styles`, one entry per block or stylesheet with its module id, and the renderer's `storyStyles.ts` puts those in the iframe head
- `src/vitePluginAstroFonts.ts` - Resolves Astro's Font Provider API in Storybook's SSR context and auto-loads fonts declared in `astro.config.*`
- `src/portable-stories.ts` - `composeStories`/`composeStory` for testing outside Storybook
- `src/docgen/` - Extracts component descriptions and prop tables from `.astro` frontmatter JSDoc. `index.ts` owns the runtime (guarded `typescript` import, tsconfig discovery, caching), `tsProject.ts` the one shared TypeScript language service, `extract.ts` the extraction itself. `apiDescription.ts` turns the props table's rows into the Markdown props and slots AI agents read through the components manifest. `docgen-worker.ts` and `docgen-payload.ts` are the Storybook 10.6 Docgen Server path: the worker-target module core's docgen worker imports, and the index-entry-to-`DocgenPayload` step behind it. `story-docs-payload.ts` builds the per-story snippets AI agents read (`experimental_storyDocsProvider` in `preset.ts`), from the renderer's `generateAstroSource` with args read statically from the CSF file. On Storybook 11 each snippet also gets its template from `generateAstroTemplate`, which Storybook fills with changed args through the renderer's `printAstroHole`, so the Code panel follows Controls. Design record: `docs/specs/docgen.md`
- `src/integrations/` - Integration adapters for each supported framework
- `src/manager.tsx` - The "Astro" panel in the Storybook UI, added by `managerEntries` in `preset.ts`. Storybook bundles it into the manager, so it only imports what Storybook 10 and 11 both provide there. Design record: `docs/specs/astro-panel.md`
- `src/serverApp/` - The Astro apps `storybook build` builds in both render modes. In static mode, `staticApp.ts` composes each Astro story's render request under Node, generates an `output: 'static'` app with one `getStaticPaths` page per set of components the stories render, runs `astro build` on it, and writes each story's HTML and its stylesheets' CSS (`toStoryRender`) into `astro-story-renders.json`; story rules run in its generated middleware (`storyRules.ts`). In server mode (`renderMode: 'server'`), at the end of `storybook build`, `vitePluginServerAppBuild.ts` generates an Astro app with one render page per story file (`build.ts`, `files.ts`), from the components `vitePluginStoryAstroImports.ts` recorded each story file reaching, and runs `astro build` on it with the project's `astro.config` and the Astro adapter from `framework.options.server.adapter`. Integrations run through `forStoryBuild`, so they add no routes or post-build output. At request time `renderApi.ts` (the `/api` routes) applies auth and story rules, then rewrites to the story file's page, which resolves the request with `storyTree.ts` and renders it through `StoryNode.astro`. Module mocks swap exports through switch modules (`vite/vitePluginModuleMockSwitches.ts`, `moduleMockSwitches.ts`), so renders run one at a time per process

#### 2. `packages/@storybook-astro/renderer` (Client)
**Purpose**: Client-side rendering logic in Storybook's preview iframe

**Key Responsibilities**:
- Render components in Storybook canvas
- Send render requests to server middleware
- Handle framework fallback rendering
- Manage styles and script hydration

**Important Files**:
- `src/render.tsx` - Exports `render()` and `renderToCanvas()` functions
- `src/renderLoadingIndicator.ts` - Shows "Rendering story…" in a canvas when an Astro render takes over 200 ms, in place of an emptied canvas or over a story the canvas still shows, and holds the canvas height from a teardown until the next Astro render writes its markup or fails (a render Storybook aborted leaves it for the render after it, a render whose canvas left the document while it waited gives it back when it settles, and a framework story releases it when it starts rendering)
- `src/storyStyles.ts` - Puts a render response's `styles` in the iframe head, one `<style>` element each. A canvas holds its styles until the next render into it replaces them or the teardown `renderToCanvas` returns removes them. Canvases that ship the same CSS share one element, which leaves with its last canvas; see `putStoryStylesInHead` for where CSS goes
- `src/renderInfo.ts` - Describes a render for the Astro panel: its islands, stylesheets and HTML, read from the server's response. `src/reportRender.ts` sends it over Storybook's channel after each render in story view, or what rendered the story instead of Astro. `src/storyFailures.ts` sends the error of a story that failed before its render; `definePreview` starts it too, so it stays free of virtual modules
- `src/preset.ts` - Defines preview annotations
- `src/slotArgs.ts` - Gives each slot its own `slot-<name>` arg and text control, folds those back into `args.slots`, and hides or locks the `slots` row once every slot has its own control (#311). Design record: `docs/specs/docgen.md`
- `src/extractArgTypes.ts` - Maps the `__docgenInfo` the framework attaches to a component stub into Storybook's props table. Registered through `preview-defaults.ts` so both CSF3 and CSF-factory stories pick it up, and exported as `./extractArgTypes` so the framework's docgen worker converts identically on the Docgen Server path
- `src/docs/` - Docs "Show code" / Code Panel source. `generateAstroSource.ts` turns a story's component and args into Astro template text (pure, no Storybook imports), or into Storybook 11's snippet template (`generateAstroTemplate`), with `printAstroHole` printing a changed arg into one; `registerPrintHole.ts` registers that printer (the `./register-print-hole` export, the story docs provider's `printHole`). `sourceDecorator.ts` emits the snippet via `emitTransformCode`. On Storybook 11 with `FEATURES.docgenServer` on, Storybook emits the story docs snippet as well, so the decorator emits its own as `previewOnly` (so the Code panel shows it over the live snippet) and again after any snippet Storybook emits for the same args, so its own lands last. With `FEATURES.experimentalLiveServerSnippets` also on, it skips a story whose story docs (the `core/story-docs` service) have a template and the snippet it prints for the story as written, since Storybook fills that template and the decorator's emit would replace it, and still emits for any other story (no snippet or template, preview-level args or `objectProps`, args an argTypes `mapping` changed, or an unset `slots` arg, which the template can't follow). A standalone `<Source>` block shows Storybook's snippet whenever the story docs have one, whatever the decorator emits; for a change the template can't follow (an unset `slots` arg, an arg with an argTypes `mapping` or `if`), the template's guard holes make Storybook show the snippet as written with a warning there. The framework's `definePreview` adds the decorator for CSF-factory previews. `registerPrintHole.ts` keeps the Astro printer in Storybook's printer slot even when another renderer's module registers one later. Shipped as the `entry-preview-docs` annotation, which `preset.ts` loads only when addon-docs is enabled, and as the `./sourceDecorator` export for `definePreview`. Design record: `docs/specs/code-panel-source.md`
- `src/decorators.ts` - `applyDecorators`, the renderer's `applyDecorators` project annotation. Composes a story's `decorators` array into a `SlotValue` tree for Astro stories (Decision 2 in `docs/specs/decorators.md#design-decisions`), or defers to Storybook's `defaultDecorateStory` for framework-delegated stories (`parameters.renderer` set)

### Data Flow

**Astro components** (server-side rendered):
```
Story File (.stories.jsx)
    ↓
@storybook-astro/renderer (decorators.ts)
    ↓ [applyDecorators composes the story's decorators into a SlotValue tree]
@storybook-astro/renderer (render.tsx)
    ↓ [detects isAstroComponentFactory flag]
    ↓ [serializes the tree and sends ONE render request via Vite HMR, tree on the `node` field]
@storybook-astro/framework (middleware.ts → astroRenderHandler.ts)
    ↓ [patchCreateAstroCompat wraps component]
    ↓ [reconstructSlots/renderDecoratedRoot resolves the tree depth-first, story leaf gets the full args pipeline]
    ↓ [Astro Container API renders to HTML]
@storybook-astro/renderer (render.tsx)
    ↓ [injects HTML into canvas]
    ↓ [scoped and imported stylesheets arrive next to the HTML and go in the iframe head; executes client scripts]
Storybook Canvas (rendered component, decorators included)
```

**Framework components** (React, Solid, Vue, etc. — delegated):
```
Story File (.stories.jsx)
    ↓
@storybook-astro/renderer (render.tsx)
    ↓ [checks parameters.renderer]
    ↓ [delegates to framework renderToCanvas BEFORE calling storyFn()]
Framework Renderer (e.g. @storybook/react-vite)
    ↓ [manages its own reactive root, and returns the teardown that unmounts it (Preact returns none)]
Storybook Canvas (rendered component)
```

## Code Conventions

### General
- **Module System**: ES modules only (`"type": "module"` in package.json)
- **File Extensions**: Use `.ts`, `.tsx`, `.js` explicitly in imports
- **Package Manager**: Yarn 4+ (Berry) with workspaces
- **Workspace Protocol**: Use `workspace:*` for internal package dependencies

### TypeScript
- TypeScript is used with proper types where possible
- `AstroRenderer` (extending `WebRenderer`) is the canonical renderer type used for Storybook generics
- Type definitions are in `types.ts` files in each package

### Naming
- Framework integration files: `packages/@storybook-astro/framework/src/integrations/[framework].ts`
- Vite plugins: Prefixed with `vite` or `vitePlugin`
- Virtual modules: Named like `virtual:astro-container-renderers`

### Imports
```typescript
// Good - explicit extension
import { handlerFactory } from './middleware.ts';

// Bad - no extension
import { handlerFactory } from './middleware';
```

### Documentation

Never commit AI planning documents, speculative implementation plans, or proposal docs unless explicitly asked. `docs/specs/` is the exception and is not a planning area: it holds design records for features that have shipped — behavior contracts and the rationale behind them. Source comments cite those files by anchor (`docs/specs/decorators.md#server-render-pages`), so renaming a heading there breaks references; `yarn lint:links` checks them. Prefer implementing the feature, updating real user-facing docs, or leaving planning notes in the conversation instead of adding files to the repo.

### Readability

Write code that is nice to read. Optimize for first-read understanding by a tired engineer, not for cleverness, symmetry, or showing off patterns.

- Prefer boring, direct code over clever abstractions.
- Use names that describe the user or product workflow, not the implementation trick.
- Choose names that read like normal English.
- Keep ownership obvious: a file should make clear what state, side effects, and workflows it owns.
- Do not add helpers, wrappers, callbacks, types, or layers unless they clearly improve readability.
- Do not hide simple one-off conditions behind grand helper names.
- Comments should explain why code exists or what boundary it owns, not restate obvious syntax.
- `useEffect` blocks should usually have a short comment explaining the side effect's job.
- JSDoc is useful for non-trivial hooks, helpers, and components when it helps orientation; skip it for obvious names.
- Tests should read like behavior or business scenarios, not framework plumbing.
- Keep readability refactors minimal and focused; do not rewrite large files unless behavior or clarity genuinely requires it.

Before finishing a change, ask whether every abstraction pays rent. If removing a helper, wrapper, comment, or type would make the file easier to understand, remove it.

## Common Development Tasks

### Adding a New Framework Integration

1. Create `packages/@storybook-astro/framework/src/integrations/[framework].ts` with a class that `implements Integration` (the abstract class in `base.ts`). `react.ts` is the simplest complete example.
2. Fill in the contract:
   - `name` - The key stories use in `parameters.renderer`, and a JavaScript identifier: the generated `virtual:storybook-renderer-fallback` module exports the Storybook renderer under this name
   - `factoryName` - Only when the factory export in `index.ts` differs from `name` (Alpine: `name = 'alpine'`, factory `alpinejs`)
   - `dependencies` - Packages the integration needs installed
   - `options` - Passed to the Astro integration, which adds the framework's Vite plugins (`include`/`exclude` select which files they compile)
   - `renderer` - The Astro renderer's `server` and `client` entrypoints, registered with the Astro Container and the browser build
   - `storybookEntryPreview` - The Storybook renderer's `entry-preview` module, used for framework-delegated stories. Omit it if stories never delegate to a Storybook renderer (Alpine)
   - `clientOptimizeDeps` - Optional. Browser packages the Vite dependency scanner can't reach from the integration's client entrypoint
   - `resolveClient(moduleName)` - Maps the Astro renderer's client module to a browser URL, or returns `undefined`
   - `loadIntegration(resolveFrom)` - Imports the Astro integration package from the user's project with `importModule` and calls it with `options`
3. Export a factory function from `integrations/index.ts`, and add the framework to `FRAMEWORKS` in `integrations/astroConfigIntegrations.ts` (keyed by `name`, with the name the Astro integration reports), so Storybook picks it up from a project's `astro.config` when `framework.options.integrations` doesn't list it
4. Add the framework's packages to the framework `package.json` `peerDependencies`, marked optional in `peerDependenciesMeta`
5. Add example components under `packages/components/src/<Component>/<framework>/`, and the framework's Vite plugin to `packages/components/vitest.config.ts` so their tests compile. Register the integration in `.storybook/main.js` and `vitest.config.ts` of `integration/astro6` and `astro7` with recursive `include` globs

**Template** (from `react.ts`):
```typescript
import type { Integration } from './base.ts';
import { importModule } from './moduleResolver.ts';

export type Options = {
  include?: string[];
  exclude?: string[];
};

export class FrameworkIntegration implements Integration {
  readonly name = 'framework';
  readonly dependencies = ['@astrojs/framework', '@storybook/framework', 'framework'];
  readonly options: Options;
  readonly storybookEntryPreview = '@storybook/framework/entry-preview';

  readonly renderer = {
    server: {
      name: '@astrojs/framework',
      entrypoint: '@astrojs/framework/server.js'
    },
    client: {
      name: '@astrojs/framework',
      entrypoint: '@astrojs/framework/client.js'
    }
  };

  constructor(options: Options = {}) {
    this.options = options;
  }

  resolveClient(moduleName: string): string | undefined {
    if (moduleName.startsWith('@astrojs/framework/client')) {
      return `/@id/${moduleName}`;
    }
  }

  async loadIntegration(resolveFrom = process.cwd()) {
    const framework = await importModule<{
      default: (options: Options) => Awaited<ReturnType<Integration['loadIntegration']>>;
    }>('@astrojs/framework', resolveFrom);

    return framework.default(this.options);
  }
}
```

And in `integrations/index.ts`:
```typescript
export function framework(options?: FrameworkOptions) {
  return new FrameworkIntegration(options);
}
```

### Modifying the Render Pipeline

**Server-side (middleware.ts)**:
- Modify `handlerFactory` to change how Astro Container is created
- Update `handler` function to change render logic
- `patchCreateAstroCompat` bridges the Astro compiler v2 (3-arg `createAstro`) and v3/v6 (2-arg) calling conventions — modify if the Astro compiler changes again
- Container configuration includes custom `resolve` function for module resolution

**Client-side (render.tsx)**:
- `renderToCanvas` delegates to framework renderers BEFORE calling `storyFn()` — this ordering is critical for frameworks like Solid that manage their own reactive roots
- A framework story's teardown is passed back to Storybook, wrapped so it only unmounts while the canvas still holds that render's root (`teardownFrameworkStory`), as an Astro teardown only clears the canvas while it still shows its render. A Docs story block runs teardowns late: React and Svelte unmount whatever root the canvas has, Vue drops whatever app the canvas has registered, and Solid disposes by story id, so a late teardown would otherwise unmount or orphan the newer story that took the canvas over. Before another framework or an Astro story uses the canvas, and on a forced remount (Solid only remounts in its own `mount`), the held framework story is unmounted first, while its DOM is still there (#238). An error from a framework story's unmount, there or in the teardown Storybook calls, is logged with `console.error`, so the next story still renders. A render that waits on that unmount claims the canvas first, and stands down if a newer render takes the canvas over meanwhile
- Modify `renderAstroComponent` to change request/response handling
- `astroRenderer.applyStyles` re-runs Vite's injected style modules in dev. Astro component styles don't go through it: they arrive with the render response (see [Styles Not Applying](#styles-not-applying))
- `activateScriptTags` re-executes `<script>` tags after HTML injection for hydration

### Debugging

**Enable Verbose Logging**:
```javascript
// Add console.log statements in:
// - packages/@storybook-astro/framework/src/middleware.ts (server rendering)
// - packages/@storybook-astro/renderer/src/render.tsx (client rendering)
```

**Check Vite HMR Communication**:
```javascript
// In browser console:
import.meta.hot?.on('astro:render:response', (data) => {
  console.log('Render response:', data);
});
```

**Inspect Astro Container**:
```typescript
// In middleware.ts handlerFactory:
const container = await AstroContainer.create({ /* config */ });
console.log('Container created:', container);
```

### Testing

**Automated Testing**: Run with `yarn test`
- Uses Vitest with happy-dom environment
- Config: `vitest.config.ts`
- Test files use `.test.ts` extension
- Test suites cover Astro, React, Vue, Svelte, Preact, Solid, and Alpine.js

**Manual Testing**: Run with `yarn dev` or a workspace `dev` script such as `yarn workspace @storybook-astro/integration-astro6 dev`
- Example stories in `src/components/*/`
- Test different framework integrations
- Check browser console for errors

#### Testing Architecture

**Portable Stories (`composeStories`)**:
The project includes a complete `composeStories` implementation in `packages/@storybook-astro/framework/src/portable-stories.ts` that enables testing Storybook stories outside the Storybook environment.

```typescript
// Available functions
import { composeStories, composeStory, setProjectAnnotations } from '@storybook-astro/framework';

// Example usage
const { Default, Highlighted } = composeStories(stories);
```

**Test Utilities**:
Testing runtime APIs are available from `@storybook-astro/framework/testing` (`packages/@storybook-astro/framework/src/testing.ts`):

- `composeStories(storiesImport, projectAnnotations?)` - Compose all stories from import
- `composeStory(story, componentAnnotations, projectAnnotations?, exportsName?)` - Compose single story
- `setProjectAnnotations(annotations)` - Set global config for tests
- `renderStory(story)` - Render composed story via Astro SSR in tests

Vitest-specific config helpers are available from `@storybook-astro/framework/vitest` (`packages/@storybook-astro/framework/src/vitest/index.ts`):

- `defineConfig(options)` - Vitest config helper with Astro integration wiring

`defineConfig` wires required test internals automatically.

**Test Structure**:
All component tests follow a uniform pattern:
```typescript
import { screen } from '@testing-library/dom';
import { test, expect } from 'vitest';
import { composeStories, renderStory } from '@storybook-astro/framework/testing';
import * as stories from './Component.stories.jsx';

const { Default } = composeStories(stories);

test('Component Default renders via SSR', async () => {
  await renderStory(Default);
  expect(screen.getByText('Expected text')).toBeInTheDocument();
});
```

### Developing Portable Stories

**Implementation Location**: `packages/@storybook-astro/framework/src/portable-stories.ts`

The portable stories implementation provides testing capabilities outside Storybook. Key components:

- **Render Function**: Mimics the main renderer's behavior for testing — detects Astro components via `isAstroComponentFactory`, delegates framework components by `parameters.renderer`
- **Storybook API Compatibility**: Matches the API of other framework portable stories implementations
- **brokenRenderers**: Currently an empty array `[]`. If a framework integration breaks, add its name here to produce clear test failures instead of cryptic errors

**Exports**:
- `composeStories(storiesImport, projectAnnotations?)` - Compose all stories from import
- `composeStory(story, componentAnnotations, projectAnnotations?, exportsName?)` - Compose single story
- `setProjectAnnotations(annotations)` - Set global config for tests

### Building

The framework and renderer are library packages consumed from `dist`:
- Run `yarn build:packages` before integration builds, Vitest runs that import package entrypoints, or manual Storybook checks.
- For local development, keep the package watcher running with `yarn dev:packages` while editing framework or renderer source.
- Integration apps import package entrypoints exactly like consumers do, so stale `dist` means stale integration behavior.

The root `package.json` lists Astro 7's integration majors (`@astrojs/react` 7, `@astrojs/preact` 6 and so on) although nothing at the root imports them. They make Yarn hoist Astro 7's integrations next to the root's Vite 8, so `integration/astro6` keeps its own Astro 6 integrations in its `node_modules`, next to its Vite 7, as a real Astro 6 project has them. Without them, astro6's integrations are hoisted to the root, load Vite 8 while astro6 runs Vite 7, and its component tests fail with `NoMatchingRenderer` (#433). Keep them in step with `integration/astro7`'s versions. Yarn warns on install that the root doesn't provide `astro`, `svelte` and the other peers these integrations ask for; that's expected, since nothing at the root loads them.

### Publishing to npm

**IMPORTANT: Always use `yarn npm publish`, never raw `npm publish`.**

The framework package depends on the renderer via `workspace:*`. Yarn Berry resolves this to the actual version at publish time. Raw `npm publish` does not understand `workspace:` and will publish it verbatim, breaking installs for consumers.

Releases publish from CI when a `v*` tag is pushed; publish by hand only when that fails. For a pre-release, use its label (`canary`, `beta`) as the `--tag` instead of `latest`.

Publish order matters — renderer first, then framework. **Always clean and rebuild before publishing** to avoid stale tsup output:
```bash
cd packages/@storybook-astro/renderer
rm -rf dist && yarn build
yarn npm publish --tag latest --access public

cd ../framework
rm -rf dist && yarn build
yarn npm publish --tag latest --access public
```

> **Stale build warning**: The `prepublishOnly` hook runs `tsup`, but tsup may reuse cached output that omits recent source changes. Always `rm -rf dist` before building. After building, verify your changes are in the dist (e.g. `grep` for a known string in `dist/chunk-*.js`) before publishing.

See [`docs/RELEASING.md`](./docs/RELEASING.md) for the full release process.

## Key Concepts

### Astro Container API
- Server-side rendering without a full Astro build
- Created in `middleware.ts` via `AstroContainer.create()`
- Renders components to HTML string: `container.renderToString(Component, { props, slots })`

### Virtual Modules
```typescript
// Defined in Vite plugins
'virtual:astro-container-renderers' // Provides addRenderers function
'virtual:storybook-renderer-fallback' // Provides framework renderers
```

### Component Detection
Astro components are identified by:
```typescript
if (Component.isAstroComponentFactory) {
  // This is an Astro component — route to server-side rendering
}
```

**Astro 6+ note**: Since Astro 6, the client-side Vite transform of `.astro` files no longer sets this flag, and Astro 7's Rust compiler (now the default) behaves the same way. The `vitePluginAstroComponentMarker` plugin detects the stub pattern (which throws "Astro components cannot be used in the browser") and replaces it with a stub that sets `isAstroComponentFactory = true`, and preserves `moduleId`. The stub carries no CSS: scoped styles ship with the server-rendered HTML (see Styles Not Applying below). The single detection string covers Astro 6 and 7.

### Framework Fallback
Stories can specify a renderer to bypass Astro rendering:
```javascript
export const MyStory = {
  parameters: {
    renderer: 'react', // Uses React renderer directly
  },
};
```

## Common Issues

### Module Resolution Errors
**Symptom**: `Cannot find module` or `Failed to resolve import`
**Fix**: Check that file extensions are included in imports and that virtual modules are properly configured in Vite plugins. For Astro font modules, check `vitePluginAstroFonts.ts`.

### Styles Not Applying
**Symptom**: Component renders but styles are missing
**Fix**: Scoped CSS ships with the render response: `createAstroRenderHandler` returns `{ html, styles }` (`StoryRender` in the renderer's `types.ts`, #235), with one entry in `styles` per `<style>` block or imported stylesheet, from `loadComponentStyles` in `lib/componentStyles.ts`. That function walks the SSR server's module graph from every component the render loaded, first compiling, without running, each import the server hasn't compiled, such as a dynamic `import()` or `import.meta.glob` target no render has called, as Astro 7's dev server does (`ensureModulesLoaded`), so its CSS doesn't depend on render order and every component a glob matches ships its CSS. It leaves alone an import loaded with a query (`?raw`, `?url`), and assets (Vite's `assetsInclude`) and JSON files, which can't import CSS. A module Vite has invalidated (an edit, or the `invalidateAll` after a story with module mocks) is compiled for its current imports, then its transform result is cleared again, since Vite's `fetchModule` tells a module runner that holds a module with a transform result to keep its cached copy. The walk records when it cleared one, so later walks don't compile it again until Vite invalidates it again. A component that fails to compile isn't walked, since its imports in the graph are from before the broken edit. It reloads an edited stylesheet through the runner so CSS Module class names stay in step, and stops at Astro's page virtual modules (`virtual:astro:page:*`) and dev CSS collectors, as Astro's dev server does, so reaching Astro 7's page list (through `astro:config/server`, say) doesn't ship every page's CSS. It then ships the CSS of every stylesheet it reaches, in import order, as an Astro page ships them: each `?astro&type=style&index=N&lang.*` sub-module, each stylesheet imported by those components and the modules they import (`import './card.css'`, Sass, CSS Modules), Vue and Svelte style blocks, and plugin virtual stylesheets. Not one loaded with `?raw`, `?url` or `?inline`. The CSS is what the SSR server compiled while rendering, recorded by `vitePluginCompiledStylesheets` (`lib/compiledStylesheets.ts`), the last normal-order plugin in both SSR servers (not `enforce: 'post'`, which would run after `vite:css-post` turned the CSS into JS), so CSS Module class names match the markup's. The renderer then puts them in the iframe head as `<style data-storybook-astro-styles>` elements (`putStoryStylesInHead` in the renderer's `storyStyles.ts`). In a static build, `toStoryRender` in `serverApp/staticApp.ts` takes them out of the page Astro built instead. Each canvas holds its styles: a rerender with changed CSS replaces them (a rerender with unchanged CSS leaves the head as it is), and the teardown `renderToCanvas` returns removes them with the story's markup whenever Storybook removes the story (navigation, remount, leaving a Docs page, the start of the next portable story run). Canvases that ship the same CSS, such as a Docs page's stories, share one `<style>` element, which leaves with its last canvas (#234); see `putStoryStylesInHead` for where CSS goes. A teardown only clears its canvas while the canvas still shows its render, since a Docs story block runs teardowns late, and a server response that arrives after a newer render into the same canvas started, after Storybook aborted the render (#271), or after its canvas left the document while the render waited (#288), is dropped, along with a server error that arrives then (#303). Server-mode stylesheet links go in ahead of all story CSS, so the story CSS wins ties against them however the page was reached. CSS added to the head later, such as a hydrated island's, still wins ties against it, as in 1.14. Check that the CSS is in the response's `styles`, that it reaches the head, and that their selectors use the same scope as the markup (the `data-astro-cid-*` attribute, or the `astro-*` class with `scopedStyleStrategy: 'class'` or `'where'`).

If only one component's styles are missing, check that the render used it: the story's `component`, a component in its args, slots or decorator tree that the handler loaded, or a component reachable through their imports, dynamic `import()` and `import.meta.glob` included. The walk skips the imports of a module that failed to run, as an earlier story's render may have left it. The walk doesn't follow a stylesheet's imports, so a component that only a CSS file or a PostCSS plugin refers to isn't included.

### Props Not Passing Through
**Symptom**: Component renders but props are undefined or wrong
**Fix**: Check `patchCreateAstroCompat()` in `middleware.ts`. The Astro compiler v2 calls `createAstro($$Astro, $$props, $$slots)` (3 args) but the Astro 6 runtime expects `createAstro($$props, $$slots)` (2 args). The wrapper detects and bridges this.

### Framework Components Render Blank or Show React Elements
**Symptom**: A framework component (e.g. Solid) shows nothing or logs "Unrecognized value. Skipped inserting {$$typeof: Symbol(react.transitional.element)}"
**Fix**: Check that the framework's `include` glob in `.storybook/main.js` uses recursive `**` patterns (e.g. `**/solid/**` not `**/solid/*`). A non-recursive glob won't match files in subdirectories, causing them to be compiled by `@vitejs/plugin-react` instead of the correct framework plugin.

### HMR Not Working
**Symptom**: Changes don't reflect without full reload
**Fix**: Verify Vite HMR event listeners are registered in `render.tsx` init function

### Framework Integration Not Working
**Symptom**: Framework components don't render or throw errors
**Fix**: 
1. Check that the integration is in the project's `astro.config` (Storybook adds an adapter for each UI framework integration there, `integrations/astroConfigIntegrations.ts`) or in `.storybook/main.js`, with recursive `include` globs. One in `main.js` replaces the `astro.config` one for the same framework
2. Verify Vite plugins are returned from `getVitePlugins()`
3. Ensure Astro renderer is configured correctly in `getAstroRenderer()`
4. In `render.tsx`, framework renderers are delegated to BEFORE `storyFn()` — if this order is wrong, reactive frameworks will have orphaned effects

### Alpine.js Not Starting
**Symptom**: Alpine.js components are not interactive
**Fix**: Check that Alpine is started in the init function of `render.tsx` and that entrypoint file exists

## Development Workflow

1. **Start Storybook**: `yarn dev` or `yarn workspace @storybook-astro/integration-astro6 dev`
2. **Make Changes**: Edit files in `packages/@storybook/*/src/`
3. **Test**: Changes hot-reload automatically (most of the time)
4. **Verify**: Check browser console and Storybook UI for errors
5. **Run Tests**: `yarn test` before committing

### Before Opening a PR

AI-generated changes get an independent review before the PR is opened. The requirement is that the reviewer starts from **fresh context**: a new agent session that sees only the committed changes, not the session that wrote them. A reviewer that shares the author's context tends to confirm the author's reasoning. Any AI tool can satisfy this; the commands below are for Claude Code.

- [ ] `nvm use`, then `yarn lint`, `yarn lint:links`, and `yarn test` pass
- [ ] All changes are committed and `git status` shows no modified files. The review can also pick up uncommitted changes, so a dirty working tree mixes work that isn't going into the PR into the review
- [ ] Your local `develop` is current: `git fetch origin develop:develop` (run it from your feature branch). The review compares against it, so a stale `develop` pulls unrelated commits into the review
- [ ] In a fresh session (new terminal, or `/clear`), run `/code-review high <your-branch>`. Use `xhigh` for changes to `render.tsx`, `middleware.ts`, or the [Astro version compatibility layers](#astro-version-compatibility-layers)
- [ ] Give the reviewer only the target, not an explanation of the change
- [ ] Each finding is fixed or deliberately dismissed with a reason
- [ ] If the fixes change behavior or touch code beyond the findings, re-run the review on the updated branch

After the PR is open, later rounds can target it by number (`/code-review high <pr-number>`). That doesn't replace the review above. Add `--comment` only if you want the findings posted on the PR; it posts them as-is, so triage first.

When you finish writing a change that's headed for a PR, tell the user to run this review in a fresh session instead of reviewing your own work.

## Project Skills

Task-specific skills live in `.agents/skills/`, and `.agents/references/` holds the background they draw on. Claude Code finds the skills through `.claude/skills`, a symlink to `.agents/skills`. Other tools can read a skill's `SKILL.md` directly.

| Skill | Use it for |
|-------|------------|
| `release-manager` | Any release: stable, canary, test or hotfix, and closing out the milestone and project board. Keep it in step with [`docs/RELEASING.md`](./docs/RELEASING.md) |
| `create-pr` | PR titles, bodies and target branches |
| `code-reviewer` | Checking a change against the project's conventions while you work. It doesn't replace the fresh-context review in [Before Opening a PR](#before-opening-a-pr) |
| `docs-reviewer` | Reviewing changes to AGENTS.md, `docs/` and the website docs |
| `test-generator` | Writing component tests with portable stories |
| `skill-creator` | Adding or changing a skill in `.agents/skills/` |

When a process changes, update the skill along with the doc it follows, so the two don't drift.

## External Resources

- [Storybook Framework API](https://storybook.js.org/docs/configure/integration/frameworks)
- [Astro Container API Docs](https://docs.astro.build/en/reference/container-reference/)
- [Vite Plugin API](https://vitejs.dev/guide/api-plugin.html)
- [Original Feature Request](https://github.com/storybookjs/storybook/issues/18356)

## Versioning and Branching

See [`docs/RELEASING.md`](./docs/RELEASING.md) for the full release process, including:
- Semantic versioning conventions
- Branching model (`main`, `develop`, `website`, `1.x`, `feature/*`, `fix/*`). Releases merge `develop` straight into `main` and `website`; `1.x` takes Astro 5 hotfixes
- Distinction between **package releases** (go through `develop` → `main`) and **website-only changes** (merge directly to `main`)
- Hotfix and mixed-change workflows
- Pre-publish smoke test (`yarn smoke`)

## Getting Help

When asking for help from AI or humans:
1. Include the full error message and stack trace
2. Specify which package the issue is in (`@storybook-astro/framework` vs `@storybook-astro/renderer`)
3. Mention what you were trying to accomplish
4. Include relevant code snippets with file paths
5. Note whether the issue is server-side (Node/Vite) or client-side (browser)

## Astro Version Compatibility Layers

These are the key adaptations that keep Astro 6 and 7 working. If Astro's APIs change in future releases, these are the places to update. (The user-facing version of this is `apps/website/src/content/docs/how-it-works/version-compatibility.md`.)

1. **`vitePluginAstroComponentMarker.ts`** — Detects the client-side stub pattern and replaces it. Astro 6's Go compiler and Astro 7's Rust compiler (now the default) both emit the same `"Astro components cannot be used in the browser"` string, so one detection check covers Astro 6 and 7. If a future compiler changes the stub text or reintroduces `isAstroComponentFactory`, update the string here (components will render blank if it stops matching).
2. **`patchCreateAstroCompat()` in `middleware.ts`** — Bridges the 3-arg and 2-arg `createAstro` calling conventions. It inspects the runtime argument count and adapts, so it handles whichever convention the compiler emits. Can be removed once every supported compiler matches the runtime.
3. **`vitePluginAstroFonts.ts`** — Resolves Astro's Font Provider API in Storybook's SSR context and auto-loads fonts declared in `astro.config.*`. Can be simplified if Astro's font plugin handles the Storybook SSR context directly.
4. **Framework delegation order in `render.tsx`** — `renderToCanvas()` delegates to framework renderers BEFORE calling `storyFn()`. Reordering this can break reactive framework rendering.
5. **Vite 8 optimizer options in `vitePluginAstroOptimizeDeps.ts`**: a Rolldown optimizer (Vite 8, or rolldown-vite 7 aliased as `vite`) gets `rolldownOptions`, or `rollupOptions` on rolldown-vite 7.0, the only key it reads; plain Vite 7 gets `esbuildOptions`. Rolldown Vites convert `esbuildOptions.plugins` but log a deprecation warning. The plugin's `config` hook reads the running Vite from its plugin context (`this.meta.rolldownVersion` on a Rolldown Vite, `this.meta` without it on plain Vite 7), because in a monorepo the Vite Storybook or `@storybook/addon-vitest` runs can't be read reliably from the filesystem (#174, #378). If Vite stops passing `rolldownVersion`, Vite 8 projects get `esbuildOptions` again, with the warning. The React refresh-wrapper guard (`vitePluginSkipNativeReactRefresh.ts`) patches `@vitejs/plugin-react`'s refresh wrapper in `configResolved`, before Vite resolves each environment's plugins. plugin-react decides from the Vite next to it (#379), so on plain Vite 7 it can hand back a hoisted Vite 8's `builtin:vite-react-refresh-wrapper`, which can't run there; the guard leaves the builtin out of that environment, and those projects lose Fast Refresh. On every Rolldown Vite (Vite 8, or rolldown-vite 7, read from `this.meta.rolldownVersion` in `configResolved`) the builtin is kept, so Fast Refresh works whenever Storybook runs a Rolldown Vite, as on Astro 7 (#380); an Astro 7 project whose Storybook resolves a plain Vite 7 still loses it. If Vite stops passing `rolldownVersion`, Rolldown Vites lose Fast Refresh. If plain Vite 7 starts resolving environment plugins before `configResolved`, a hoisted Vite 8 builtin gets through there and every client module transform fails with "Missing field `moduleType`" and iframe.html returns a 500 (#379).
6. **`lib/componentStyles.ts` and `lib/compiledStylesheets.ts`** — Ships the CSS the SSR server compiled for every stylesheet a render's components import, recorded by a plugin that runs after Vite's CSS compile and before `vite:css-post` turns the CSS into a JS module, as Astro 7's own `astroDevCssContentCachePlugin` does. A `<style>` block is recognized by Astro's internal style sub-module id (`Component.astro?astro&type=style&index=N&lang.css`); if Astro renames it, a block the server didn't compile is no longer reported, and if Vite reorders its CSS plugins, stories render unstyled. The walk stops at Astro's page modules (`\0virtual:astro:page:*`) and dev CSS collectors (`\0virtual:astro:dev-css*`) and neither compiles nor walks `\0virtual:astro:server-island-manifest`. If Astro renames the page modules, stories ship every page's CSS. If it renames the manifest, the walk refills it, server islands use a stale map, and stories ship the CSS of every server island discovered so far.
7. **`importAstroConfig.ts`**: loads `astro/config` with Node's `require` (require(esm)), not `import()`, because from Astro 7.4.9 the markdown plugin `getViteConfig` loads calls `import.meta.resolve` at its top level, which Vitest's module runner doesn't support (#329). It falls back to `import()` on `ERR_REQUIRE_ESM`, `ERR_REQUIRE_ASYNC_MODULE`, `ERR_REQUIRE_ESM_RACE_CONDITION`, `ERR_INTERNAL_ASSERTION` (how Node 22 reports a `require()` of a module an `import()` is still loading) and `ERR_REQUIRE_CYCLE_MODULE`. Under Vitest that fallback fails again on 7.4.9+, and today it shows only as `NoMatchingRenderer` in `renderStory` (#388). If Node renames those codes, or Astro stops calling `import.meta.resolve` at load time, update or simplify this.

8. **The render apps (`serverApp/`)**: the generated pages of both build modes import `renderComponent`, `renderTemplate` and `maybeRenderHead` from `astro/runtime/server/index.js`, which Astro 7.4.10+ marks as internal, and server mode's render API hands a request to a page through `Astro.locals` and `context.rewrite`. If Astro moves those exports, server and static builds fail to compile; if a rewrite stops keeping `locals`, every render page answers 404. In a project with actions, server mode also generates a middleware that refuses requests for an action unless `framework.options.server.actions` is set. It asks `getActionContext` from `astro:actions`, which Astro's own dispatch uses, and relies on middleware running before that dispatch. It keeps the real function from when it loads, since a story's module mocks apply to the whole process while it renders. If Astro changes that order, a public Storybook runs the project's actions for anyone. The generated actions file uses `export { server } from`, since Astro adds its `/_actions/` route only when it finds that name in the file. The server app sets `build.format: 'directory'`, Astro's default, which the preview's action URLs are built for. `forStoryBuild` wraps the integrations another integration adds, including the ones Starlight splices into `config.integrations`. `@astrojs/runtime`'s `renderToResponse` could replace the page rewrite once it's stable.

9. **`placeholderAstroAdapter.ts` and the plugin filter in `vitePluginAstro.ts`**: Astro throws `ActionsWithoutServerOutputError` for a project with `src/actions` and no adapter, so every `getViteConfig` call passes a placeholder adapter with no hooks (#437), except component tests whose `astroConfigFile` sets its own adapter. If Astro starts requiring more of an adapter, those projects fail to start again. The preview keeps Astro's `astro:actions` plugin, for components that import it in the browser, without its server restart. With addon-docs loaded (`usesAddonDocs`: only that addon adds `mdx` to Storybook's `resolvedReact` preset), the preview's config also drops `@astrojs/mdx`'s Vite plugins by name (`@mdx-js/rolldown`, `@mdx-js/rollup` before version 8, `@astrojs/mdx-postprocess`), so addon-docs alone compiles `.mdx` docs pages. It always sets `prefetch: false` (#422), as the render apps do. Astro then throws on an import of `astro:prefetch`, so `vitePluginNoPrefetch` answers it first, in every Vite config that compiles components; if Astro renames that module, components that import it fail again. If `@astrojs/mdx` renames its plugins, docs pages fail with `MDXError` again.

## Future Considerations

- **Performance**: Current implementation makes network requests for each render
- **Type Safety**: Many areas use loose typing that could be improved
- **Testing**: Expand test coverage for edge cases and error scenarios
- **Error Handling**: Better error messages and recovery
- **Documentation**: API documentation and more usage examples
- **Portable Stories**: Consider delegating to framework-specific composeStories when available
- **Astro 8+**: Astro 6 and 7 are supported today. Monitor for breaking changes in future major releases and adjust the compatibility layers above accordingly.

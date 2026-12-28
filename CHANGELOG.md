# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.2.0] - 2026-12-28

### Added
- An "Astro" tab next to Controls and Actions shows what the server produced for an Astro story: its HTML before hydration, each island with its `client:*` directive and props, the stylesheets it ships in cascade order, and how long the render took (#162). It works in dev, static builds and server builds without setup, on Storybook 10 and 11. Set `parameters.astroPanel.disable` to hide it.

### Changed
- The `slots` row in Docs and Controls is hidden when every slot a story fills has its own text control, since it only repeated them (#311). It stays, with its JSON editor, when a slot holds a component or its own control is missing, turned off or filtered out. If a slot's control only shows in some places, such as in Controls but not in Docs, the row stays without the editor. It also stays, without the editor, when the project gave the row a description, name or category of its own. Set `argTypes.slots.table.disable` to `false` to keep it, or to `true` to always hide it.
- The published packages no longer include their test files (#406).
- A story's CSS travels next to its HTML instead of inside it, in dev, static builds and component tests (#235). A static build writes each story as `{ html, styles }` to `astro-story-renders.json`, in place of the HTML strings in `astro-prerendered-stories.json`, so a browser that cached the old file doesn't mix the two. Stories look the same.

### Fixed
- A stylesheet link inside a `<noscript>` no longer applies to the story, nor does a `<style>` in one in a static build, as on an Astro page with JavaScript on (#235).
- `storybook dev`, `storybook build` and component tests work in a project that defines Astro actions (`src/actions/index.ts`), which failed with `ActionsWithoutServerOutputError` (#437). Storybook's own Vite configs now have a placeholder adapter, since Astro requires one for actions. The site's adapter isn't loaded into them. UI framework components and scripts that import `astro:actions` load in the preview too. A server build refuses requests that call an action with a 403, since anyone who can open the Storybook could send one. Set the new `framework.options.server.actions` to `true` to let scripts and islands call them.
- Storybook's `.mdx` docs pages work with `@astrojs/mdx` in `astro.config`, or Starlight on Astro 7, which adds it. `storybook build` failed with `MDXError`, and `storybook dev` failed to load the pages (#422).
- Stories render with Starlight in `astro.config`. The prefetch script it turns on stopped every story with `__PREFETCH_PREFETCH_ALL__ is not defined` (#422). Built stories don't ship Astro's prefetch script, whether Starlight or the site turns it on. A component that imports `prefetch()` from `astro:prefetch` renders in dev, builds and component tests, and the call does nothing.
- An integration that calls the setup hook functions Astro doesn't document, such as the `addPageExtension` `@astrojs/mdx` uses, no longer fails `storybook build` with "addPageExtension is not a function" (#422).
- In server mode, Astro stories render when an integration sets `i18n` with a prefixed default locale, as Starlight does for a site without a root locale. Every one answered 404 (#422).
- Integrations that Starlight adds, such as its sitemap, no longer write files into the built Storybook (#422).

## [2.1.0] - 2026-12-20

### Added
- Storybook uses the UI framework integrations in the project's `astro.config` (`@astrojs/react`, `@astrojs/vue`, `@astrojs/svelte`, `@astrojs/preact`, `@astrojs/solid-js` and `@astrojs/alpinejs`) in `storybook dev` and component tests, as builds already did, so `framework.options.integrations` is optional. A project set up with `npm create storybook`, which lists none, no longer fails in dev with `NoMatchingRenderer` for an island or "Renderer 'react' not found" for a delegated story (#456). Each integration keeps its `include` and `exclude` options from `astro.config`. One listed in `framework.options.integrations` or Vitest's `defineConfig` replaces the `astro.config` one for the same framework. For a framework taken from `astro.config`, a missing Storybook renderer (`@storybook/react` and so on) fails only the stories that set `parameters.renderer`, with a message naming the package to install. In component tests, `renderStory` renders them too, but their Vite plugins don't join the Vitest config, so the test run doesn't change (`@astrojs/solid-js`'s plugin would switch it to jsdom); a test that imports a framework's files itself still needs the framework in `defineConfig`'s `integrations`. With `astroConfigFile`, they come from that file, read relative to the working directory as Astro reads it.

### Fixed
- Props tables, the components manifest and the Astro story snippets AI agents read keep working on Storybook 11.0.8 and later, whose docgen and story docs providers take a list of stories files (storybookjs/storybook#38356). Without this, the Docgen Server, on by default on Storybook 11, failed every component in a request, framework components included (#460). Earlier Storybook versions work as before. Thanks to @JReinhold for the report.
- `@types/sanitize-html` is a dependency of `@storybook-astro/framework`, since its published types import `sanitize-html` for the `sanitizeHtml` option. Without it, a project with `skipLibCheck: false` and `noImplicitAny` got TS7016, and the option was typed as `any` otherwise (#405).
- The Docs props table reads an `@slot` description from a `{/* … */}` comment with whitespace or line breaks between the braces and the comment, as Prettier writes a comment it wraps, and from a JSDoc-style block opened with `/**` across several lines. A wrapped description loses the indentation its lines share and, in a JSDoc block, each line's leading `*`, while Markdown lists, nesting and code blocks stay. Write lists with `-` bullets, since a `*` starting each line can read as a JSDoc gutter (#458).
- Storybook's dependency optimizer leaves `virtual:astro:app-entrypoint/@astrojs/vue` external, as it does `virtual:astro:vue-app`. `@astrojs/vue` 7.1.3 and later import their app module under that name, and Vite 7's esbuild optimizer can't resolve it, so Vue stories could fail to load in an Astro 7 project whose Storybook runs Vite 7.

## [1.19.2] - 2026-12-19

### Fixed
- Props tables, the components manifest and the Astro story snippets AI agents read keep working on Storybook 11.0.8 and later, whose docgen and story docs providers take a list of stories files (storybookjs/storybook#38356). Without this, the Docgen Server, on by default on Storybook 11, failed every component in a request, framework components included (#460). Earlier Storybook versions work as before. Thanks to @JReinhold for the report.

## [2.0.0] - 2026-12-05

### Breaking changes

This release drops older setups and rebuilds server and static builds on `astro build`. The [migration guide](https://storybook-astro.org/guides/migrating-to-2/) says what to change. Each item below has its full entry under Changed and Removed.

- Astro 6 or 7 is required. Astro 5 and Vite 6 stay on 1.x (#433).
- Node.js 22.19.0+ or 24+ is required. Node 20 stays on 1.x.
- Server mode (`renderMode: 'server'`) is built with `astro build` and needs an Astro adapter as `framework.options.server.adapter` (#423).
- `framework.options.server.serverUrl` and `STORYBOOK_ASTRO_SERVER_URL` are gone: the render API runs on the Storybook origin (#423).
- Static builds render Astro stories with `astro build`, which can change what a built Storybook ships (#423).
- `vitestPatchForSolidJs` is no longer exported from `@storybook-astro/framework/vitest` (#319).
- `RenderPromise` is no longer exported from `@storybook-astro/renderer/types` (#332).
- Storybook 11 prereleases no longer install: the Storybook peer ranges (`storybook`, `@storybook/react`, `@storybook/preact`, `@storybook/svelte`, `@storybook/vue3` and `storybook-solidjs-vite`) are now `^10.0.0 || ^11.0.0`, since Storybook 11 is stable (#442). A project on a Storybook 11 prerelease has to move to stable 11.0.0 or later before it installs 2.0.

Storybook 10 and 11 are both supported, and the Docgen Server's Storybook 11 default is unchanged since 1.17.0. See the [version support policy](https://storybook-astro.org/reference/version-support/) for how long 1.x gets fixes.

### Added
- On Storybook 11, an Astro story's snippet in the Code panel, Show code and `<Source>` blocks follows Controls through Storybook's live snippets (#444). The framework's story docs provider now sends each generated snippet with a template that marks where each arg prints, and registers the printer Storybook fills it with (the provider's `printHole`), so a changed value prints in place, in `storybook dev` and in a built Storybook: a changed prop prints its new value, a cleared one leaves the tag, an object prop updates its frontmatter `const` (an object given to a prop the story didn't set as one prints in its attribute instead), a prop the story's args don't have is added, and an edited slot replaces that slot's content (a slot that holds a component keeps it, as on the canvas). A value the snippet can't write, such as an object that refers back to itself or one whose `toJSON` throws, shows the snippet as written with a warning naming the arg. Show code and the Code panel no longer also generate the snippet in the browser for a story whose Storybook snippet is the one they'd generate for the story as written, so it doesn't replace Storybook's. Any other story keeps the snippet generated in the browser from its current args in the Code panel and Show code, as on Storybook 10, and it replaces Storybook's whenever Storybook's arrives later: one the stories file can't give a snippet, such as one whose args use an imported fixture, one with args or `docs.source.objectProps` set in `.storybook/preview.js`, which the stories file's snippet doesn't reflect, one whose args an argTypes `mapping` turned into other values, which Storybook would fill with the option's key instead of the value it maps to, one Storybook has no template for, and one whose `slots` arg is cleared. A standalone `<Source>` block shows Storybook's snippet for every story the stories file has one for, so for those stories it shows the stories file's snippet, filled with the changed args where Storybook can. Where it can't, it shows the snippet as written with a warning naming the arg: after a change to an arg whose argTypes in the stories file have a `mapping` or an `if` (or the arg an `if` depends on), and after the story's `slots` arg is cleared. A story whose `argTypes` the stories file holds in a variable, or whose `if` reads a global, gets no template, so it shows the snippet as written once a control changes. For a story whose template has an arg with a `mapping` or `if`, Show code and the Code panel keep the snippet generated in the browser. A tag laid out one attribute per line keeps `/>` on its own line once every attribute is cleared. The Astro printer stays registered when a stories file imports `@storybook/react`, `@storybook/vue3`, `@storybook/svelte` or `storybook-solidjs-vite`, whose modules register their own. With `features.experimentalLiveServerSnippets: false`, a standalone `<Source>` block shows the snippet as written, and Show code and the Code panel generate it in the browser from the current args, as on Storybook 10. A stories file the framework passes on to another provider keeps that provider's snippets but not its templates, since Storybook registers one printer and the Astro one can't fill them. Portable stories (`composeStories`, addon-vitest) no longer generate a snippet, as Storybook's own don't.

### Fixed
- In server mode, a story whose component imports through a tsconfig path alias, such as `~/components/Card.astro`, renders instead of returning a 500 (#136). Thanks to @pedrodim for the report.
- On Storybook 11 with the Docgen Server on and `features.experimentalLiveServerSnippets: false`, the Code panel and Show code no longer sometimes show the stories file's snippet in place of the one generated from the story's current args (#444). Storybook emits the stories file's snippet too, and on a story's first render it could arrive after the generated one; the generated one is now emitted again after it.
- A CSF-factory preview (`definePreview` from `@storybook-astro/framework`) now gets the snippet generated from a story's args in Show code and the Code panel, as a `.storybook/preview.js` does. It generated none before, so Show code showed the story's source.
- An object or array prop named after a JavaScript reserved word, such as `class`, now gets a frontmatter `const` that parses in Show code and the Code panel (`const _class = …` instead of `const class = …`), as does one named `Astro`, `Fragment` or `$$props` (or another `$$` name), which the Astro compiler already declares or a snippet needs.
- The story snippet AI agents read (and, on Storybook 11, the Code panel's) no longer prints `new Date(2024, 0, 15)` as a 1970 date. A date built from parts, or from a string other than an ISO date (`'2024-01-15'`) or an ISO date-time ending in `Z` or an offset, such as `'2024-01-15T10:00'` or `'01-15-2024'` (which the build machine would read in its own time zone), isn't read statically, so the story gets a warning instead, as for other args the stories file can't give.

### Changed
- Generated Astro snippets now put a blank line between frontmatter `const`s, on Storybook 10 and 11, in Show code, the Code panel and the snippets AI agents read (#444), so a `const` a control clears on Storybook 11 leaves the others as a fresh snippet prints them. Snapshot tests of a snippet with more than one `const` need updating. On Storybook 10 a long tag with no attributes now prints as `<Name />`, and a prop named after a reserved word gets a `const` that parses (see Fixed).
- A story with `parameters.docs.source.code: ''` no longer gets the generated snippet (#444). An empty `code` is now left to Storybook, as any other `code` is: Docs blocks show the empty snippet, and the Code panel shows the story's source. Before, the generated snippet replaced it.
- **Breaking:** server mode (`renderMode: 'server'`) is built with `astro build` (#423). `storybook build` now also generates an Astro app with one render page per story file and builds it with your project's `astro.config` and the Astro adapter you pass as `framework.options.server.adapter`, such as `node({ mode: 'standalone' })` from `@astrojs/node` or `vercel()` from `@astrojs/vercel`. The adapter is required. The Storybook UI is the app's public directory, and the preview calls the render API at `api/render` next to it, so one deployment serves both; with `@astrojs/node` you start it with `node storybook-server/server/entry.mjs`. Astro bundles each story's styles, scripts, islands, fonts and `url()` assets as for a page of your site, so `<Font>` no longer throws `FontFamilyNotFound` in server builds (#247) and assets that component CSS loads with `url()` no longer return 404 (#305). The render app takes its Vite plugins and aliases from `astro.config`, and combines integrations as dev does: those in `framework.options.integrations`, with their options, plus those in `astro.config` they don't replace. `framework.options.fonts`, when set, replaces `astro.config`'s fonts, as in dev. It doesn't build your site's `src/pages`, integrations add no routes or post-build output to it, and their page scripts are left out, as in dev and static builds. Renders run one at a time per server process, because a story's module mocks replace a module's exports for the length of its render. A module passed to `mock()` in the story rules file, or a project module it imports with a relative path, must be a string literal, and the helper must be called `mock`, since the build reads them from those files; a story that mocks a module the build didn't find fails to render. As in dev, an export a mock leaves out is `undefined`. Unlike dev, a module loads once per server process, so a value it computes at its top level from a mocked function keeps whatever its first load got. A story also gets the CSS of the other Astro components its story file reaches, since each story file has one render page. A mocked npm package is bundled into the render app so its imports can be replaced, and the build fails if `astro.config` forces it external. A name re-exported with `export *` can't be mocked through the re-exporting module; the render fails with an error saying to mock the module that declares it. The render app is served from `/`, so it ignores `base`, `trailingSlash`, `build.assetsPrefix` and `redirects`, and keeps only `i18n`'s locales and default locale, so `astro:i18n` works. It reads `content.config`, `live.config` and the actions file, so `getCollection()`, `getLiveCollection()` and actions work in stories. It doesn't run `src/middleware` or integrations' middleware, as dev and static renders don't. A Storybook served under a subpath, behind a proxy that strips it, works, except for server islands and actions, which call `/_server-islands/` and `/_actions/` at the root of the host. The render app replaces `session` with a memory driver, unless your `session` is `false`, and ignores an integration's `session` change, so an adapter such as `@astrojs/cloudflare` adds no `SESSION` KV binding. Stories rarely need a session store, and a component that calls `Astro.session` gets memory that lasts as long as the server process, not your session store. On Cloudflare, `@astrojs/cloudflare` replaces the render app's image service and, by default, adds an `IMAGES` binding that a deploy has to provision; pass `cloudflare({ imageService: 'passthrough' })` to leave the binding out, which `<Image>` then serves from `/_image` as the original file (checked with `wrangler dev` only, not a deploy). Based on @slawekkolodziej's server render app in #153.
- Static builds (`renderMode: 'static'`) render Astro stories with `astro build` too (#423). After the preview build, each Astro story is composed with its args and decorators as before, then rendered by a generated Astro app with one `getStaticPaths` page per set of components stories render, built with your project's `astro.config` and `output: 'static'`. Astro compiles each story's styles, `<script>`s, islands, images and fonts as it would for a page of your site, replacing the framework's own prerender, island build and CSS collection. Small scripts and images may now be inlined, as Astro and Vite inline them on your site. Story rules and their module mocks apply as in server builds, with the same `mock()` limits. As before, a story ships only the CSS of the components it renders, as `<style>` elements the renderer moves into the iframe head. `<Font>`'s CSS is left out for families the head already defines (#248), and the story HTML's `/_astro/` URLs are relative. Story files are found from where `storybook build` runs, as in server builds, so `storybook build -c apps/site/.storybook` from a monorepo's root no longer fails to find them. A `server:defer` component renders in place at build time, since a static Storybook has no server to fetch it from; before, its fallback showed and the island's request 404'd. In static and server builds alike, a built script loads the files it needs (a `?url` import, a dynamic import's preloads) from the Storybook folder `iframe.html` is in, and a built stylesheet's `url()` is relative to the stylesheet, so a Storybook served under a subpath loads them. An image a client script imports as an object (`logo.src`), a root-relative path to a `public/` file (`/logo.svg`, `url(/fonts/a.woff2)`) and a URL built from `import.meta.env.BASE_URL` still point at the root of the host. The render apps set Vite's `experimental.renderBuiltUrl` for this, so a project's own is ignored.

### Removed
- **Breaking:** server mode's snapshot render server is gone (#423), with `framework.options.server.serverUrl`, `STORYBOOK_ASTRO_SERVER_URL` and the generated Hono app in `storybook-server/index.js`. The render API is part of the Astro-built app and always runs on the Storybook origin. Storybook warns when either setting is still there.
- **Breaking:** Astro 5 and Vite 6 are no longer supported (#433). Storybook Astro 2.0 supports Astro 6 (Vite 7) and Astro 7 (Vite 8). Astro 5 projects keep using 1.x. The peer ranges drop `astro` 5, `vite` 6 and the integration majors only Astro 5 uses (`@astrojs/alpinejs` 0.4, `@astrojs/preact` 4, `@astrojs/react` 4, `@astrojs/solid-js` 5, `@astrojs/svelte` 7, `@astrojs/vue` 5). Storybook no longer looks for `astro.config.cjs` or `astro.config.cts`, which only Astro 5 reads.
- **Breaking:** Node.js 20 is no longer supported. Both packages now need Node.js 22.19.0+ or 24+: Astro 6.0.6 and later need 22.12.0+, and Storybook 10 needs 22.19.0+ on Node 22. Node 20 worked with Astro 5 and Astro 6.0.0–6.0.5; on Node 20, stay on 1.x.
- **Breaking:** `vitestPatchForSolidJs` is no longer exported from `@storybook-astro/framework/vitest` (#319). It was deprecated in 1.14.0: Astro components with Solid children render under Vitest without it, and `defineConfig` stopped adding it then. If your Vitest setup still adds it to an Astro `integrations` list, remove that call and the import; nothing replaces it.
- The Vue integration no longer stubs `virtual:@astrojs/vue/app`, the app module name only `@astrojs/vue` 5 (Astro 5) imports (#320). `@astrojs/vue` 6 and 7.0–7.1.2 import `virtual:astro:vue-app`, which is still stubbed. 2.0 already drops Astro 5, so no action is needed.
- **Breaking:** `RenderPromise` is no longer exported from `@storybook-astro/renderer/types` (#332). It described the framework's internal dev render requests, and nothing in the renderer used it. If you imported it, define the type in your own code.

## [1.19.1] - 2026-11-30

### Fixed
- On Storybook 11.0.0-rc.2 and later, story docs for AI agents (`docs-show`, `docs-show-story`) no longer fail (#420). Storybook 11 changed `experimental_storyDocsProvider` to pass and expect an object with an `extract` function instead of a function (storybookjs/storybook#37205). The framework now accepts either shape, so Storybook 10.6 keeps working too. Astro story snippets also no longer get another provider's `import` line printed above them.

## [1.19.0] - 2026-11-27

### Fixed
- `storybook build` no longer fails with `ReferenceError: document is not defined` in a project whose `.storybook/preview.ts` registers addon-docs, such as the CSF-factories setup `npm create storybook` writes on Storybook 11 (`definePreview({ addons: [addonA11y(), addonDocs()] })`) (#410). The static prerender stubbed `@storybook/addon-docs` and `@storybook/blocks`, but Vite loads a package it treats as external straight from Node without asking its plugins, so the real addon-docs loaded and read `document`. This happened when a story imported the preview by relative path (`../../.storybook/preview`) or a subpath import (`#.storybook/preview`), and when the prerender loaded `preview.ts` for its global decorators and parameters, which it skipped with an "Unable to load" warning. Both now load the stubs, so the prerender also applies that preview's global decorators and parameters to CSF3 stories. A decorator in a classic preview object, a meta or a story that reads a browser-only global such as `document` or `window` when it's called can't run in the Node prerender, so it's skipped for the Astro stories it wraps, which are prerendered with their other decorators, with a warning naming the story and the error (#413). A `definePreview()` preview's global decorators aren't covered yet: one that reads a browser-only global still leaves the stories it wraps out of the prerender, with a `Dropped story` warning, until #411 lands. A decorator that throws any other error, or a story whose own render throws, still leaves the story out of the prerender, with a `Dropped story` warning.

## [1.18.0] - 2026-11-22

### Changed
- The Controls & ArgTypes docs now say that on Storybook 11, Astro stories run by `@storybook/addon-vitest` get no extracted props while the Docgen Server is on, as React and Vue stories do there (#368): the Docgen Server's worker doesn't run in Vitest, so the component has no `__docgenInfo`, Storybook infers no `argTypes` from its props, and an `argTypesRegex` action only covers props the story names in its `args` or `argTypes`. Stories render the same, and `argTypes` a story declares still apply.
- `@storybook-astro/renderer` no longer installs `@types/node` 20 into your project (#333). If your code uses Node's types (`process`, `node:` imports, or `"node"` in a tsconfig `types` list) and your project doesn't list `@types/node`, add it: `npm i -D @types/node`. The renderer listed it as a dependency although only its own build uses it, so a Node 22 or 24 project could end up with two `@types/node` majors. The renderer's published types don't use Node's. If you type-check dependencies' types (`skipLibCheck: false`), keep your own `@types/node` installed, since Storybook's and Vite's types use it.

### Fixed
- On Storybook 11, a project without a usable TypeScript gets one warning about it instead of two (#367). Storybook warned while deciding the Docgen Server default, and Storybook Astro's extractor warned again in different words. Only the extractor's warning is left. When the reason is TypeScript 7, it now says to install TypeScript 6 as `typescript`, keeping TypeScript 7 under an alias, and links Storybook's TypeScript 7 instructions. A project without addon-docs, where the extractor doesn't run, gets the same warning once at startup (naming the installed TypeScript 7, if that's the reason) unless its main config sets `docgenServer`, so a components manifest that `@storybook/addon-mcp` turns on doesn't lack Astro props without a reason. The test-build, `docgen: false` and `docgen.propFilter` checks that keep the Docgen Server off or extraction in the Vite plugin are now made in one place, so the Docgen Server default, the Docgen Server and the Vite plugin can't disagree about them.
- A story delegated to a framework with `parameters.renderer` is unmounted when Storybook removes it, so its effects clean up (#238). The renderer dropped the teardown that React, Vue, Svelte and Solid return, so their roots stayed mounted, with effects, timers and subscriptions still running, after the reader moved to another story, remounted the story or left a Docs page. React, Vue and Svelte roots stayed mounted until a reload or until the same framework rendered into that canvas again. Solid keeps its roots by story, so a Solid story stayed mounted until a reload, and returning to it after another story could show a blank canvas. A teardown only unmounts while the canvas still holds its story, so a Docs story block's late teardown leaves a newer story alone, and a rerender that fails leaves the last story's teardown working. A framework story is unmounted before a story of another framework or an Astro story renders into its canvas, and before a remount, which Solid's renderer only handles in its own `mount`. If that story's cleanup throws, the error is logged and the next story still renders. A Solid story block on a Docs page can still render blank after the page rerenders, such as after a toolbar change (#394). Preact's renderer returns no teardown, so Preact stories are unchanged.
- `framework: { name: '@storybook-astro/framework' }` with no `options` works (#370). Storybook passes the framework no options then, and `storybook dev`, `storybook build` and the Vitest plugin failed with "Cannot read properties of undefined (reading 'resolveFrom')" until the config added `options: {}`. The framework now uses its defaults, as it does for `options: {}`.
- React Fast Refresh now works on Vite 8 / Astro 7 (#380). The dev server dropped `@vitejs/plugin-react`'s native refresh wrapper on Vite 8 to avoid a "Missing field `moduleType`" error on the preview's `iframe.html` (#139), so editing a React component reloaded the preview and lost its state. That error doesn't reproduce on Vite 8.0.0 to 8.3.8 and most likely came from the Vite mismatch in #379, so the wrapper is now kept on Vite 8, and React stories and React islands in Astro stories keep their state across edits. On Vite 6 and plain Vite 7 it's still left out when plugin-react hands back a hoisted Vite 8's wrapper, which can't run there (#379).
- On Windows, islands in Astro stories hydrate in `storybook dev` (#382). An island's `component-url` was its bare file path, such as `C:/project/src/ContactForm.tsx`, which the browser read as a URL with a `C:` scheme, so the island's import failed with "Not allowed to load local resource" and it stayed server-rendered HTML. It's now served through Vite's `/@fs/` route, as the island's `renderer-url` already was, and so is a mocked island's `component-url` and a component `<script>`'s `src`. Thanks to @Dan503 for the report and the fix.
- Component tests that render stories with `renderStory` work on Astro 7.4.9 and later (#329). Every story with a framework component (React, Vue, Svelte and the others) failed with `NoMatchingRenderer`, because from Astro 7.4.9 the markdown plugin that `astro/config`'s `getViteConfig` loads calls `import.meta.resolve`, which Vitest's module runner doesn't support, so the test renderer started without the framework renderers. The framework now loads `astro/config` with Node's `require`, outside the runner. This needs Node 20.19+ or 22.12+, which can `require` ES modules; on older Node the framework falls back to `import()` and the error remains. Storybook itself was not affected.
- A prop's `@default` JSDoc tag now fills the props table's **Default** column, and the default AI agents read, when the component's `Astro.props` destructuring gives the prop none (#371). The docs said it did, but the tag was ignored. The default shows as the tag writes it, so `@default 'md'` shows `'md'`, and a `docgen.propFilter` reads its value as it reads a destructuring default's, so `@default true` gives `true`. The tag doesn't make a non-optional prop optional. As with `@ignore`, a base interface's `@default` applies only to a prop the component's `Props` doesn't redeclare.
- `@ignore` on a base interface's prop no longer hides a prop the component's `Props` redeclares, whether `Props` extends the base or intersects with it (#373). The prop lost its props-table row, its control and its line in the props AI agents read. `@ignore` on the component's own declaration still hides the prop, as does `@ignore` on a base prop `Props` inherits without redeclaring, however far up the chain, and `@ignore` on any constituent of a `Props` written as a union, such as `type Props = A | B`. A `Props` that intersects a base with a discriminated union, such as `type Props = Base & { label: string } & ({ kind: 'a' } | { kind: 'b' })`, isn't written as a union, so its own members override the base's tags. The redeclaration has to be a member written in the `Props` declaration itself, in `interface Props` or in an object literal in `type Props = …`: one in a separate named interface that `Props` extends or intersects counts as inherited, so a base's `@ignore` or `@default` still applies to it. A quoted key in the `Astro.props` destructuring, such as `'aria-label': ariaLabel = 'Close'`, now gives its prop the default, so the prop is no longer shown as required with no default, and the default prop filter keeps it when it's declared only in Astro's DOM types.

## [1.17.0] - 2026-11-17

### Changed
- On Storybook 11, the Docgen Server and the components manifest are now on by default, as they are for React and Vue (#214). AI agents using `@storybook/addon-mcp` get each Astro component's description, props, slots and story snippets without any configuration. The Docgen Server stays off in a project that sets a custom `docgen.propFilter` (a filter can't reach Storybook's docgen worker), where extraction stays in the Vite plugin, or turns extraction off with `docgen: false`. It also stays off with no usable TypeScript installed, and then neither path extracts props: Storybook and Storybook Astro both log how to fix it. Where the Docgen Server is off, the manifest lists no Astro components. A `componentsManifest` set in `.storybook/main.js` overrides this default. Turn the Docgen Server off with `features: { docgenServer: false }`, or only the manifest with `features: { componentsManifest: false }`. Measured on `integration/astro7` with Storybook 11.0.0-beta.0, the dev server was ready about 1.5 s sooner with the Docgen Server on (median 9.1 s against 10.7 s), and the first Docs props table filled about 1.6 s later (4.6 s against 3.0 s), since the worker loads TypeScript on the first request rather than while the dev server starts. Storybook 10.6 is unchanged: the Docgen Server and the manifest are still opt-in there.
- `viteFinal` no longer sets `optimizeDeps.esbuildOptions` or `optimizeDeps.rolldownOptions` in the config it returns (#378). A Vite plugin adds them once Vite has loaded, for the optimizer the running Vite uses. A `viteFinal` in `.storybook/main.js` that pushes onto `optimizeDeps.esbuildOptions.plugins` or `external` now needs to create them first, and filtering out the `storybook-astro:dep-scan` plugin there no longer removes it. To drop the framework's optimizer options, filter the `storybook-astro:optimize-deps` plugin out of `config.plugins` instead.

### Fixed
- The props table shows each default as the component's `Astro.props` destructuring writes it (#355). A string default on a prop whose type isn't just `string`, such as `href = '/home'` on `string | URL`, used to lose its quotes, a variable default on a `string` prop (`label = defaultLabel`) was quoted as if it were text, and a `null` or `undefined` default was left out. A string default now keeps the quotes the component uses, so `size = 'md'` shows `'md'` rather than `"md"`, as in React's props tables.
- A prop whose JSDoc has `@ignore` no longer gets a props-table row, a control or a line in the props AI agents read (#356).
- AI agents get a prop's whole type, where TypeScript used to shorten a long object type to `{ ...; }` or a long union to `... 12 more ...` (#357). The props table still shows the shortened type.
- With the Docgen Server on, each slot row in the Controls panel has its text control again, starting at the story's content (#267). A slot whose story content is a component, such as `slots: { default: Badge }`, has no control, and a stray `slot-<name>` value, from an old URL say, no longer replaces that component with text. As on the builder path, the `slots` JSON editor is locked when every slot the story fills has a text control.
- In a static build, every Controls row of a story whose `component` is an Astro component is disabled (#375). With the Docgen Server on, prop rows and the rows of slots a story leaves empty kept a working control that changed args but not the pre-rendered story. With or without it, so did an arg the story sets that has no row of its own, such as `slots` holding a component or a `class` the component doesn't declare.
- In a monorepo, the framework now sets the dependency optimizer's options for the Vite that actually runs Storybook or `@storybook/addon-vitest` (#378). It used to read the version of the Vite the project resolves, which in a monorepo can differ from the one running: a pnpm app on Vite 8 without a direct `vite` dependency resolved an older Vite hoisted to the workspace root, so it set Vite 8's deprecated `optimizeDeps.esbuildOptions`, which logs a warning, and skipped the Vite 8 React Fast Refresh workaround. A plugin now reads the running Vite when Vite loads it, which also covers rolldown-vite 7 aliased as `vite`. The Fast Refresh workaround now applies on any Vite except rolldown-vite 7, to every `@vitejs/plugin-react` the dev server loads that hands back Vite 8's native refresh wrapper, including one added by a later `viteFinal`.

## [1.16.0] - 2026-11-11

### Added
- Storybook 11 support, alongside Storybook 10 (#205). Both packages accept Storybook 11, its prereleases included, as do the framework's optional peers for the React, Preact, Vue and Svelte renderers. Storybook 11 needs Node 22.12 or later. Install `@storybook/builder-vite` at the same version as `storybook`. The renderer's type declarations now build against Storybook 11's story context types, and with the Docgen Server enabled, a stories file's meta docblock still becomes the component description on Storybook 11 (#207).
- Solid stories work with the Storybook 11 builds of `storybook-solidjs-vite`, which export the Solid 1 preview entry as `renderer/solid1` (#208).
- The Controls & ArgTypes docs page has a "Components manifest and AI agents" section (#323). Its `.storybook/main.js` example turns on the components manifest that `@storybook/addon-mcp` reads, on Storybook 10.6 and 11, and it lists what the manifest needs. Since 1.14, builds with the manifest and the Docgen Server on no longer log a manifest error (#183).
- With the Docgen Server and the components manifest on, AI agents now get an Astro component's props and slots (#353). `@storybook/addon-mcp`'s `docs-show` used to return only the name and description, because Storybook doesn't pass the props table's rows to agents. The docgen payload now also carries them as Markdown (`apiDescription`): a `Props` type in the shape Storybook gives React components, with each prop's type (a union of literals lists its values, even behind a `type Variant = …` alias), whether it's optional, its default as the component writes it (`'/home'` stays quoted, `defaultTitle` doesn't gain quotes) and its description, then a list of slots and how a story fills them through `args.slots`. `/manifests/components.html` shows the same Markdown, and `storybook build` writes it in each component's `services/core/docgen/` file. As for React components, `docs-show` now shows code for a component's first three stories and lists the rest by name (agents fetch those with the story documentation tool).
- With the Docgen Server on, AI agents now get each Astro story's description and an Astro snippet (#354). `@storybook/addon-mcp`'s `docs-show` used to list no stories for an Astro component, and `docs-show-story` failed with "Available stories: none". The framework now provides Storybook's story docs: the snippet comes from the same generator as Show code, frontmatter import included, and is built from the args written in the stories file (merged over the meta's). A story whose args aren't all literal values, such as a component in a slot or an imported image, gets a warning naming the arg instead of a snippet. A function arg, such as an `fn()` spy or a method like `onClick() {}`, is left out, as Show code leaves it out. A story whose `render` function doesn't take args, or whose `parameters` (or its meta's) isn't written inline, such as one set from a variable or spreading another object, gets a warning instead of a snippet, since the snippet could show the wrong story. A story's hand-written `parameters.docs.source.code` is used as written, or gets a warning when it isn't a plain string (one built with `dedent`, say), and `objectProps: 'inline'` set on a story or its meta applies. With the Docgen Server on, a standalone `<Source>` block, such as one in an MDX page, shows this snippet, so it doesn't follow Controls, even for a story set to `docs.source.type: 'dynamic'`. Show code under a story on the Docs page doesn't use it and still follows Controls, as does the Code panel after the first edit. Args and an `objectProps` set in `.storybook/preview.js` aren't applied to the snippet. The description is the story's `parameters.docs.description.story`, as on the Docs page, or else its JSDoc comment. `storybook build` writes the snippets to `services/core/story-docs/`. Works on Storybook 10.6 and 11.

### Fixed
- Leaving an Astro story while the server is still rendering it no longer reloads the preview iframe (#271). Storybook gives a story it removes a few ticks to finish, then reloads the page; the Astro render now stops waiting as soon as Storybook aborts it, and drops the server's response. This affected clicking another story during a slow render. On a story that uses `mount`, leaving the story or changing a Control while it renders still reloads the preview when its play function keeps running for more than a few ticks after `mount()` returns, such as while it awaits `findBy*` queries or other polling, because Storybook puts the story back into its playing phase after `mount()` returns.
- An Astro render whose story has gone, because Storybook aborted it or its canvas left the document, no longer reports a server failure that arrives afterwards (#303). An abandoned portable story run used to reject with the error, or with "Unable to reach Astro rendering server", and a Docs page could pass it to a story block that had already unmounted.
- Leaving an Astro story while it renders now cancels its render request, instead of only ignoring the response (#342). In server mode, clicking quickly through several slow stories could leave six or more requests open to the render server, fill the browser's connections to it, and make the current story fail with "Unable to reach Astro rendering server"; the abandoned fetches are now aborted. In dev, an abandoned request no longer holds its 5 s timer. In both modes the server still renders every request it received, including ones still queued behind another render, so the current story can still time out when the renders queued ahead of it take more than 5 s together. A story Storybook has already removed when its render begins, such as a play function calling `mount()` after the story was left, no longer sends a render request at all.
- Show code and the Code panel no longer break on args that JSON can't represent (#273). A Symbol arg, or an object prop holding a BigInt or a reference back to itself, used to throw inside the source decorator, leaving Show code empty and logging a story render error. Such a prop is now left out of the snippet, and a BigInt is written with its `n`. Inside object and array props, a `Date` is now written as `new Date(...)` instead of a string, `NaN` and `Infinity` as themselves instead of `null`, and `undefined`, function and Symbol array entries as `undefined`. An own `__proto__` key is written as `["__proto__"]`, so the pasted literal adds the key instead of setting the object's prototype.
- A `@storybook/addon-vitest` run exits as soon as its tests finish, instead of printing `close timed out after 10000ms` and waiting out Vitest's `teardownTimeout` (#312). The addon starts two Vite servers, and the framework's internal Astro server for the first one was never closed.
- In a project with more than one `astro.config.*` file, Storybook now searches in Astro's order, `.mjs`, `.js`, `.ts`, `.mts`, then `.cjs` and `.cts` (Astro 6 and 7 no longer read these two, but Storybook still checks them last) (#257). Before, it checked `astro.config.ts` first, so a leftover `astro.config.ts` next to an `astro.config.mjs` supplied the integrations, `vite.plugins`, fonts, `scopedStyleStrategy` and `compressHTML`.

## [1.15.0] - 2026-11-02

### Added
- The Docs props table lists the slots an Astro component accepts, in a **Slots** section, whether or not a story passes content to them (#188). They're read from the component's `<slot>` elements and its `Astro.slots.render()`/`has()` calls. A comment starting with `@slot` directly before a `<slot>` becomes its description.
- Each slot gets a text control in the Controls panel, starting at the story's content for that slot, so slot HTML can be edited without the `args.slots` JSON editor (#203). The edit is folded back into `args.slots` and wins over the story's own value; until a slot's control is edited, changes to `args.slots` (such as a play function's `updateArgs`) still show. A slot holding a component has no control. When every slot a story fills has its own text control, the `slots` row no longer offers a JSON editor, since an edited slot control would override it. A plain-text slot edit (ASCII letters, digits, spaces, `_` and `-`) is saved in the story's URL, so it survives a reload or a shared link; Storybook leaves an edit with HTML, punctuation or any other character, such as an accented letter, out of the URL (#306). With the Docgen Server enabled, slots are listed but have no text control yet.
- Stylesheets imported by the components a story renders and the modules they import (`import './card.css'`, Sass, CSS Modules and plugin virtual stylesheets such as `virtual:uno.css`) now ship with the story, as an Astro page ships them (#223, #243). So do the `<style>` blocks of Vue and Svelte components the story renders on the server (#241). Before, only Astro `<style>` blocks did. The CSS is what the SSR server compiled while rendering the story, so CSS Module class names match the markup (#242). A component or stylesheet loaded with a dynamic `import()` or `import.meta.glob` ships its CSS whatever earlier stories loaded, and, as in Astro dev, so do the other components the same glob matches (#245). Those are compiled for their CSS but not run, so a glob match that imports a browser-only library doesn't log an error or break a later story that renders it, and a large glob doesn't slow the first render as much (#277). Images and JSON files a glob matches aren't compiled. A hydrated island's own stylesheets ship with the server render too, so they can be in the preview's `<head>` twice. Stylesheets that ship with a story come after the styles imported in `.storybook/preview.js`, so at equal specificity they now win over overrides in `preview.css`. A global stylesheet imported by a layout ships only with the stories that render that layout, so keep its `.storybook/preview.js` import unless every story does: see the Styling guide. Stylesheets imported with `?url`, `?raw` or `?inline` aren't applied, so they don't ship. In dev, editing a stylesheet a component imports directly reruns the story; one imported through a `.ts`/`.js` module, with `@import`/`@use` from another stylesheet, or from outside Vite's `server.fs.allow` (a linked package, for example), and a Vue or Svelte component's `<style>` block, still need a reload or a Controls change to show the edit (#229).
- `parameters.docs.source.objectProps: 'inline'` writes object and array props out in the attribute in Show code and the Code panel, instead of as a frontmatter `const` (#190). Set it in `.storybook/preview.js`, on a component's meta or on a story. The default, `'frontmatter'`, is unchanged.
- An Astro story that takes longer than 200 ms to render shows "Rendering story…" in the canvas, and after 2.5 seconds a hint that the render is still working (#236). If the previous story has been cleared (a story switch, a remount, a saved edit, or a Controls change on a story that uses `mount`), it takes the place of the story. If the story is still showing, as on most Controls changes, it overlays the story, which stays visible, and keeps its spinner and text in view on a story taller than the window. The canvas also keeps its height while the next render is on its way, so the page doesn't collapse and regrow, and a remount or a Docs story block keeps the reader's scroll position. The spinner stays still for readers who prefer reduced motion.

### Changed
- Show code and the Code panel put a tag on one attribute per line when an attribute spans lines (an inline object, or a multi-line string prop) (#190). A multi-line string used to stay inside a one-line tag. Its continuation lines are still not indented, so the value is unchanged.

### Fixed
- Astro component `<style>` blocks are now scoped the way Astro scopes them (#189). Storybook used to inject each `<style>` block's raw source globally, so rules could reach elements Astro would never style, such as HTML passed into a `<slot />`, and components sharing a class name could style each other. Every story now ships the CSS Astro compiled for the components it rendered, scoped the same way as the markup, in dev, static builds and server mode. In server mode, images and fonts the CSS loads with `url()` don't load yet (#225), and a render server deployed outside the project doesn't get its PostCSS config or stylesheets imported through an alias (#230). A static build now fails when a component's styles can't be loaded, instead of publishing the story unstyled. `<style lang="scss">` blocks now work too, compiled with the project's own `sass` package. Before, dev skipped them with a warning and builds shipped the raw SCSS, which browsers ignore. The styles are added to the preview's `<head>` as `<style data-storybook-astro-styles>` elements, one per `<style>` block, so the canvas holds only the story's markup (#224). `renderStory` in `@storybook-astro/framework/testing` does the same with `document.head`, and now returns the story's markup without the CSS. Without a DOM (`environment: 'node'`), it returns the markup only. On a Docs page, stories that ship the same CSS share one copy of it in the head (#234). Once two stories share a stylesheet it stays where it is, so two stories that need shared stylesheets in opposite orders get the first one's order.
- `scopedStyleStrategy` and `compressHTML` from `astro.config.*` now apply in Storybook, in dev, static builds, server mode and component tests (#226). Before, components always compiled with Astro's defaults, so a project using `scopedStyleStrategy: 'where'` or `'class'` got different selector specificity in Storybook than on its site. Static builds and server mode now also load the integrations declared in `astro.config.*`, as dev already did, so one that sets up Vite or PostCSS itself, such as `@astrojs/tailwind`, styles stories in a build too. In server mode, if the render server fails to start with them, for example because one of them, or a Vite plugin it adds, reads a file the deployed snapshot lacks, Storybook logs a warning and retries without the project's integrations, as before. If the retry fails too, its error is reported. A static build fails instead. `astro.config.mts` and `astro.config.cts` are now read too, and server mode now copies `astro.config.cjs`, `.mts` and `.cts` into its snapshot. A CSS Module naming function or pattern that a project integration sets is kept in builds, where only Astro 7.4's own dev naming is dropped (#258).
- Fonts declared under `fonts:` are now injected into the iframe head in static and server builds, so the font CSS variables are defined outside the dev server. In server builds, a story that renders `<Font>` still fails with `FontFamilyNotFound`, because the render server doesn't receive the fonts yet. Each font family is resolved once per Storybook process, rather than once per internal Vite server, and families that share a provider share its metadata fetch. A prerendered story that renders `<Font>` no longer carries a second copy of the font CSS the head already has, unless the head is missing that family because its first resolve failed or found no faces (#248).

## [1.14.0] - 2026-10-24

### Added
- Storybook 11 readiness for the Docgen Server flag (#206). Storybook 11 renamed `features.experimentalDocgenServer` to `features.docgenServer` and reads only the new name, while Storybook 10.6 reads only the old one. The framework now reads whichever name the installed Storybook reads, and warns once when only the other name is set.

### Changed
- The Solid integration's optional peer is now `storybook-solidjs-vite` (`>=10.0.0 <10.1.0 || ^10.6.0`) instead of the abandoned `storybook-solidjs` (#209). The integration already loaded `storybook-solidjs-vite`; only the declared peer was wrong.

### Deprecated
- `vitestPatchForSolidJs` from `@storybook-astro/framework/vitest` (#209). Astro components with Solid children render under Vitest on Astro 5, 6 and 7 without it, so `defineConfig` no longer adds it. It will be removed in the next major version.

### Fixed
- With `storybook-solidjs-vite` 10.1 or later (10.7 is the current `latest`), `storybook build` failed for any project using the Solid integration with `Missing "./renderer/entry-preview" specifier` (#209). That package moved its Solid 1 preview entry to `renderer/solid-legacy` in 10.6; the integration now reads the installed package's exports and uses whichever entry it has. 10.1–10.5 export no browser entry at all and now get an error naming the supported versions.
- CSS Module styles were missing from static builds and server-mode builds on Astro 7.4 (#199), e.g. a React component's `.module.css` classes on the Docs page. Astro 7.4 sets a path-based `css.modules.generateScopedName` for dev only, so the prerendered HTML and the emitted stylesheet used different class names. The build's internal SSR server now uses Vite's default naming, as on Astro 7.3 and earlier.
- `storybook build` and `storybook dev` logged `Failed to run dependency scan` (and, on some setups, failed outright in Astro's toolbar plugin) from the framework's internal SSR Vite servers (#184). Those servers only render on the server, so their client dependency optimizer is now turned off.
- Builds with both `features.componentsManifest` and the Docgen Server enabled failed to write the components manifest (`experimental_manifests must supply components.meta.docgen`), while still exiting 0 (#183). The framework now declares its docgen engine for the manifest.

## [1.13.0] - 2026-10-19

### Added
- Support for `@astrojs/react` 7 (#192). Its peer range was `^4 || ^5 || ^6`, so with npm, installing the framework next to the current `@astrojs/react` failed with ERESOLVE.
- Support for Vitest 5 (#193). The optional `vitest` peer range is now `^4.1.0 || ^5.0.0`, and the Astro 7 integration app runs its component tests and addon-vitest story tests on Vitest 5.

### Fixed
- Docgen extracted no props on Windows, so the autodocs props table only showed props inferred from a story's `args` (#185). The virtual TypeScript file for each component was registered under a `\`-separated path, but TypeScript asks for files with `/` separators, so it never found it. Component descriptions were unaffected.
- With TypeScript 7 (the native port) installed, docgen crashed `storybook dev` and addon-vitest runs with "Cannot read properties of undefined (reading 'Latest')" (#197). TypeScript 7 has no JavaScript compiler API, so component descriptions and props tables are now skipped with a warning to install TypeScript 5 or 6.
- TypeScript in an Astro component `<script>` reached the browser untranspiled in `storybook dev` and threw a `SyntaxError` (#187). The renderer's re-import token was appended after `lang.ts`, which stopped Vite from compiling the script as TypeScript.
- Static builds left pre-rendered Astro stories pointing at the build machine (#186). A component `<script>` kept its dev-server URL (`/<abs path>/X.astro?astro&type=script&index=0&lang.ts`) and 404'd, and an image only the server-side render imported — a component passing its own import to `<Image>` or `getImage()`, or a `?url` import from outside the project root — stayed a `/@fs/<abs path>` URL. Processed scripts are now bundled into `_astro/` with the hydrated islands, for the story's component and every component it renders; they are read with the project's own Astro compiler, so the script indices match the rendered HTML on Astro 5, 6 and 7. Images the build never emitted are copied into `_astro/` under a content hash. Images passed in through args also map to the asset the build already emitted when that asset's hash contains `-` or `_` — the lookup now uses the file name Rollup records instead of parsing the hashed one.
- Images imported from `src/` stopped loading on Astro 7.4 (#196): it no longer reads the image service Storybook installed on `globalThis.astroAsset`, so `<Image>` rendered `/_image?href=…` URLs that 404 in dev and in static builds. The service is now also passed to Astro as `image.service.entrypoint` (exported as `@storybook-astro/framework/image-service`), which works on Astro 5–7.4, including in `renderStory` component tests.
- Astro font families resolved to nothing on Astro 7.4, failing every story that renders `<Font>` ("No data was found for the `--font-…` family"): its providers request their APIs through a `fetch` passed to `init()`, which Storybook now supplies.
- `storyRules` module mocks were ignored by `storybook build` (#194). The build prerender registered its fallbacks and the story mock resolver after Astro's own `enforce: 'pre'` plugins, so Astro's `astro:content` resolver answered first; they now come first, as in `storybook dev`.
- Static builds left `/@fs/` image URLs in place when the project path contained a space or another character URLs encode (`My%20Projects`), so those images 404'd.

## [1.12.0] - 2026-09-10

### Added
- JSDoc/props extraction can now run in Storybook's Docgen Server instead of the Vite plugin (#173). Set `features: { experimentalDocgenServer: true }` in `.storybook/main.*` and extraction moves into the long-lived worker thread Storybook core owns, off the dev server's critical path, with per-component JSON snapshots under `services/core/docgen/` in static builds. The props table is identical either way — it is the same extractor and the same argTypes conversion, just running elsewhere. Requires Storybook 10.6+; on 10.0–10.5 the flag is accepted but extraction stays in the builder and logs why. `docgen.propFilter` is not available on this path, because a descriptor's options are structured-cloned across the thread boundary and a function cannot be.
- Docs "Show code" and the Code Panel now show the Astro template a story's args describe — `<Card title="Hello" featured>` — instead of falling back to the raw story file (#106, #161). The snippet regenerates on every render, so it follows Controls changes, and a manual `parameters.docs.source.code` still overrides it. Framework component stories are unaffected. The generator is shipped as a docs-only preview annotation, so projects without `@storybook/addon-docs` don't load it. See [Showing component source](https://storybook-astro.org/writing-stories/controls/#showing-component-source) for the serialization rules.

### Fixed
- Importing a story whose component uses `astro:assets` failed at module load with `TypeError: Unknown file extension ".astro"` on Vitest below 4.1.0 (#117). `vitest` is now declared as an optional peer dependency (`^4.1.0`) so a mismatched version surfaces a clear warning instead of a cryptic runtime error.

## [1.11.0] - 2026-08-27

### Added
- Component descriptions and prop documentation are extracted from JSDoc in a component's `.astro` frontmatter, so autodocs pages populate without `argTypes` boilerplate in story files (#163, #110). Covers per-prop descriptions, types and defaults, select controls for literal union props, and types imported from other files including through tsconfig `paths` aliases. Inherited DOM attributes are filtered out while destructured props are kept. Opt out with the `docgen` framework option.
- `@storybook/addon-vitest` support: Storybook's official test runner now runs Astro component stories as Vitest browser tests on Astro 5, 6 and 7 (#159). Stories render through the same server-side pipeline the canvas uses, and play functions run against the resulting DOM. This was previously believed to require `astro@7.0.6`; it does not — the upstream crash ([withastro/astro#16275](https://github.com/withastro/astro/issues/16275)) originates in Astro's `astro:server` Vite plugin, which the framework already strips from the Storybook Vite config, so no version guard is needed. Note that `@storybook/addon-vitest` resolves each `stories` entry against your `.storybook` directory, so absolute story globs silently match nothing — keep them relative.

### Fixed
- Vite's dependency scanner can now read `.astro` files (#159). It classifies `.astro` as an HTML type and regex-matches `<script>` out of the raw source, stripping HTML comments but not JavaScript ones — so a `<script>` mentioned inside a frontmatter JSDoc comment was treated as real markup, and the resulting unparseable slice aborted the entire scan (`Failed to run dependency scan. Skipping dependency pre-bundling`). Dependencies were then discovered mid-run and Vite reloaded the page, which under `@storybook/addon-vitest` landed during test collection and surfaced as `Vitest failed to find the current suite` or `TypeError: Illegal invocation`. The framework now hands the scanner the file's import graph instead, on both optimizer backends (esbuild for Vite 6/7, Rolldown for Vite 8).
- The framework read the Vite version from the copy hoisted beside its own package rather than the one the project runs, so every Vite-version gate in the preset was wrong for projects on a different Vite major than the hoisted one (#159). This meant Astro 5/6 projects in a monorepo missed the Vite ≤7 optimizer options and received Vite 8-only dev-server workarounds they did not need.
- The Storybook renderer entry-preview exclusion was gated on Vite 8 despite guarding against an esbuild (Vite ≤7) failure, and only ever applied because of the version-detection bug above (#159).
- The internal Astro SSR Vite server is now closed when the parent server closes (#159). It was never closed, so it kept the process alive — harmless in Storybook dev, which force-exits, but every `@storybook/addon-vitest` run ended with `close timed out after 10000ms`.
- Islands (`client:*`) declared inside `.astro` components nested inside a story's top-level `.astro` file are now collected for the **static build** (#168). `collectHydratedComponentPaths()` previously only inspected the top-level file's imports, so a nested island's `<astro-island component-url>` stayed a raw filesystem path in `astro-prerendered-stories.json` — a 404 and no hydration on a published static Storybook. The collector now recurses into imports that resolve to `.astro` files (guarded against circular imports), feeding nested islands into the same asset build as top-level ones so they're rewritten to built `./_astro/*.js` assets with their extracted CSS.
- Vite plugins auto-loaded from the project's `astro.config` are now applied to every render pipeline, not just the main Storybook build (#170). The static prerender SSR server, the hydrated-island asset build, and the dev-mode internal SSR server previously never received these plugins, so components depending on one (e.g. `vite-svg-loader`'s `.svg?component` imports) rendered broken markup in the static output — data-URI element tags in prerendered HTML and `InvalidCharacterError` on hydration. The dedupe-and-append logic is now shared across all four pipelines via a common helper.

## [1.10.0] - 2026-08-02

### Added
- Decorator support (#40): Storybook's decorator API now works for Astro component stories — global (`.storybook/preview.js`), component-level, and story-level decorators all compose into the story's server-rendered tree in a single request, reusing the configured-component slot machinery. Three decorator shapes are supported: a component descriptor (`{ component, props?, slots? }`, with the story auto-placed in the default slot), an HTML string built around `` Story() `` (e.g. `` (Story) => `<div>${Story()}</div>` ``), and a bare Astro component (`decorators: [Wrapper]`) as sugar for the descriptor form. Works in dev mode, server mode, static prerender (decorators run at build time against `initialGlobals`), and the portable-stories testing API (`composeStories`/`composeStory`/`renderStory`). Framework component stories (React, Vue, etc.) keep Storybook's own decorator composition; Vue decorators need the render-function form (`(story) => () => h(...)`), not the documented `{ components, template }` shape — see the Decorators guide for details.

### Fixed
- `setProjectAnnotations` is no longer silently ignored by `composeStories`/`composeStory` in the testing API (#40). Both functions previously passed an effectively-empty `defaultConfig` into Storybook's internal composition helpers, which blocked their `?? globalThis.globalProjectAnnotations` fallback from ever running — so a test's `setProjectAnnotations([preview])` never actually reached a story composed without an explicit `projectAnnotations` argument. Any global `decorators`, `parameters`, etc. set that way are now applied as expected.
- Bare Astro components used as decorators (`decorators: [Wrapper]`) now work through real Storybook story preparation, not just direct calls to `applyDecorators` (#40). Storybook wraps every decorator entry in a generic hook-tracking function before handing it to the renderer, which previously made a bare-component decorator get invoked as if it were a decorator function, throwing the "Astro components cannot be used in the browser" stub error instead of wrapping the story.
- Imported SVG files are now correctly passed as Astro `SvgComponent` args (#154). Previously, an SVG imported as `import StarIcon from './star.svg'` was treated as a plain object and rendered as markup, rather than detected as an Astro SVG component and rendered via the component pipeline.

## [1.9.0] - 2026-07-18

### Fixed
- An array slot's string entries are now sanitized together as one HTML document instead of each entry in isolation, so a wrapper tag's opening and closing halves can live in separate array entries around a component (#149). Previously, sanitization auto-closed an entry like `'<div>'` on its own and discarded a lone `'</div>'` in a later entry, so the component ended up rendered as a sibling after a self-closed wrapper instead of nested inside it.

### Changed
- Storybook updated to 10.5.2 (#151).

## [1.8.0] - 2026-07-02

### Added
- Configured-component slots: a `slots` entry can now be a `{ component, props, slots }` object, placing a child component in a parent's slot **with its own props and slot content** — and slot entries can be arrays that mix plain HTML strings with (configured) components (#146). This extends the bare component-as-slot support from #128, which rendered the child with default props and no slots. A configured component's `props` are passed through untouched (not HTML-sanitized); its `slots` are sanitized like any other string slot. Component tags written inside a *string* are still not compiled — pass the imported component reference.

## [1.7.1] - 2026-06-27

### Fixed
- `storybook build` no longer fails with `ReferenceError: document is not defined` during the static prerender for **CSF4** projects that register addons whose UI kit touches the DOM (e.g. `@storybook/addon-a11y`, `@storybook/addon-themes`) (#145). CSF4 stories import `@storybook/preview`, which re-exports the project's `.storybook/preview.ts` and pulls those addons — and through them `storybook/internal/components`, which reads `document` at module load under Node. The prerender now stubs `@storybook/preview` with a minimal CSF4 factory (it only needs each story's component and args), sidestepping the project preview and its entire addon graph. This generalizes the earlier per-package docs stubs (#121, #130), which only covered `@storybook/addon-docs`/`@storybook/blocks`.

## [1.7.0] - 2026-06-26

### Added
- Astro components can now be passed as **props** (`args: { Icon }`, rendered by the parent via `<Comp />`) and as **slot content** (`args.slots.default`, the React `children` pattern) — closes #128. Component slot content keeps its own rendered markup; plain-string slots are still sanitized.
- Astro 7 support — verified against Astro 7's Rust compiler (now the default) and Vite 8 (Rolldown). No configuration changes are required to move an Astro 6 setup to Astro 7.
- New `integration/astro7` and `integration/astro7-server` example apps, plus an `astro7` smoke-test template. CI build, browser-test, smoke-test, and publish workflows now cover Astro 5, 6, and 7.

### Changed
- Peer dependency ranges widened to accept Astro 7 (`astro`, and the `@astrojs/*` framework integrations at their Astro 7 majors) and `@vitejs/plugin-react@6`.
- `get-tsconfig` dependency aligned to the exact version Astro pins (`5.0.0-beta.4`), so Astro 6.4+/7 and the framework resolve a single deduped copy that exposes both `getTsconfig` and `readTsconfig`.

### Fixed
- Images served from the project's `public/` directory now render in the **static build**. During prerender, Astro's `<Image>` emits a dev-only `/@fs/<root>/public/...` URL; for bundle assets the framework already rewrote these to their emitted paths, but public files (copied verbatim to the output root) were left pointing at the broken `/@fs/` path, so they 404'd. Such URLs are now rewritten to their served root path (e.g. `/images/logo.png`).
- `optimizeDeps.esbuildOptions` is now only set on Vite ≤7, removing the deprecation warning emitted under Vite 8 (the Rolldown optimizer reads `rolldownOptions`).
- Storybook dev server no longer hangs with a blank preview under Astro 7 / Vite 8. Two Vite 8-only issues are now handled in the dev config: `@vitejs/plugin-react`'s native Fast Refresh wrapper (a Rolldown builtin) threw ``Missing field `moduleType` `` while transforming the preview `iframe.html`, 500-ing every story; and the dependency optimizer failed on the Storybook renderer entry-previews that ship non-JS source (e.g. `@storybook/svelte`'s `.svelte` files), 504-ing every renderer. React components still render in dev; only React Fast Refresh is unavailable (component edits trigger a full reload).
- `@vitejs/plugin-react` is now an **optional** peer dependency, matching the other framework integrations. It was the only integration peer not marked optional, so `npm install` in a project without React (e.g. an Astro 6 / Vite 7 content site) tried to satisfy it, picked `@vitejs/plugin-react@6` (which requires Vite 8), and failed with `ERESOLVE` against the project's Vite 7.
- `Date` (and other non-plain object) story args are no longer corrupted before rendering. The client-side marker serializer added for component-as-prop/slot support walked every object with `Object.entries`, which flattened a `Date` to `{}` — so it never round-tripped to an ISO string and the component hit `date.toISOString is not a function`. The serializer (and the server-side prop reconstructor) now only recurse into plain objects, leaving `Date`, `RegExp`, `ImageMetadata`, etc. intact.
- `Date` args also survive the **static build** (`renderMode: 'static'`) prerender path. There the args arrive as real `Date` objects (not transported as strings), so every arg-walking step had to leave them intact. Both `processImageMetadata` and `reviveDateStrings` previously recursed into a `Date` with `Object.entries`, flattening it to `{}` and producing `RangeError: Invalid time value` when a component formatted it. All arg walkers now only recurse into plain objects.

## [1.6.0] - 2026-06-19

### Added
- Default docs story height set in renderer for consistent documentation views

### Fixed
- Font CSS is now injected into the render response so fonts declared in `astro.config` load correctly in the browser
- `@storybook/blocks` stubbed in SSR prerender to fix `document is not defined` errors
- `*.astro` type shim now auto-applied via triple-slash reference in `dist/index.d.ts`
- TypeScript errors across the framework package resolved
- Default docs story height now applied to CSF-factory story previews
- Replaced deprecated `tsconfck` dependency with `get-tsconfig`
- Astro component scripts now re-run on story navigation

## [1.5.0] - 2026-06-13

### Changed
- Default `renderMode` is now `'static'` instead of `'server'`

### Fixed
- `AstroComponentFactory` type is now callable to match Astro language server shape
- Child component scoped styles are now correctly loaded when rendering parent stories
- Hybrid CSS injection approach resolves 'No Astro CSS' error in certain configurations

## [1.4.0] - 2026-06-09

### Added
- Astro 6 Font Provider API — font providers declared in `astro.config` are now resolved and injected during Storybook SSR

### Fixed
- User `astro.config` integrations are now auto-loaded into Vite, so framework-specific plugins (e.g. `@astrojs/react`) no longer need manual configuration
- Tsconfig path aliases (e.g. `@/components/...`) now resolve correctly for embedded island hydration
- Renderer annotations are now composed into `definePreview` for CSF4 compatibility

## [1.3.0] - 2026-06-06

### Added
- Factory story-rule mocks — `defineStoryRules` now supports factory functions for dynamic mock values

### Fixed
- Date props (e.g. `pubDate`) now survive JSON serialization across the render pipeline — previously caused `date.toISOString is not a function` errors in components like FormattedDate
- Restored missing `./node` export dropped during dist migration
- Removed preset re-export from index entry to prevent bundler conflicts and excluded framework from Vite `optimizeDeps`
- Hydrated framework component styles now emitted correctly in static prerender builds
- `defineStoryRules` and `StoryRule` types moved to the `./node` entry so they resolve in Node-only contexts
- Scoped `hasDefaultExport` check to `.jsx/.tsx` files only in the hydratable component scan
- Renderer now clears the canvas when switching between framework renderers, preventing stacked DOM from different frameworks
- Suppressed unanalyzable dynamic import warning emitted by Vite during SSR
- Restored built server hydration and interactive behavior for server-mode stories
- Astro container now loaded via Vite SSR for correct slot class identity
- Excluded `fsevents` and `preview-api` from `optimizeDeps` to prevent bundling errors

### Changed
- Unified Astro render pipeline and shared production render runtime across dev, static, and server modes
- Simplified Vite plugin naming conventions
- Integration examples now consume compiled package dist instead of source

## [1.2.0] - 2026-05-09

### Added
- Controls panel is now automatically disabled for Astro stories in production (static Storybook) builds

### Fixed
- Resolved broken images and escaped slot HTML in static prerender
- Alpine.js component detection no longer incorrectly includes plain `.ts`/`.js` files in the hydratable source scan
- Svelte and Vue component chunks now emitted directly instead of through virtual modules, improving static build compatibility
- Prevented `vite-plugin-svelte` from processing component virtual module stubs
- Passthrough image service now correctly injected during Astro 6 build prerender
- React plugin `include` filter in vitest configs now uses a RegExp for compatibility with more project setups
- `setProjectAnnotations`, `composeStory`, and `composeStories` are now generic over renderer type for improved TypeScript support
- Widened `@vitejs/plugin-vue` peer dep range to `^5.2.3 || ^6.0.0` and `@vitejs/plugin-vue-jsx` to `^4.1.2 || ^5.0.0` — fixes install conflict when using `@astrojs/vue@6`

## [1.1.1] - 2026-05-07

### Fixed
- Stubbed `astro:toolbar:internal` virtual module in Storybook context to prevent build errors with Astro's internal toolbar module
- Renderer now resolved via `import.meta.resolve` for compatibility with pnpm installations

## [1.1.0]

### Added
- Nested Astro component rendering support — components can now include other Astro components as children
- Image support via astro:assets Image component — integrated passthrough image service into the renderer
- definePreview and defineMain helpers for improved type safety and DX in preview.js and main.js files
- Pre-release smoke test infrastructure — validates compiled packages work in real Astro 5 and 6 projects before publishing
- Astro integration virtual module stubs (@astrojs/react:opts, astro:preact:opts, etc.)

### Fixed
- TypeScript declarations now properly generated with tsconfig.json in both packages
- Resolved implicit any and Integration[] | undefined type errors in middleware plugin
- Virtual module ambient declarations now globally visible across the framework
- Middleware path correctly resolved from compiled dist chunks
- Global setup correctly compiled and resolved from dist/
- Server entry resolved correctly from package root for tarball installations
- Framework package now includes @storybook/builder-vite in smoke test dependencies
- Removed invalid --no-telemetry flag from storybook build
- Fixed portable timeout wrapper in smoke test orchestration

### Changed
- Release Manager skill updated with release branch cutting workflow
- Documentation updated for nested component support and assets handling

## [1.0.3] - 2026-03-24

### Fixed
- Fixed Astro 5.17.2+ compatibility by requiring Vite 6.4.1+ — the framework package previously allowed Vite 5.x which caused "Cannot read properties of undefined (reading 'name')" error due to missing Vite 6+ `this.environment` feature

## [1.0.2] - 2026-03-24

### Added
- Vite 5.4.0+ support — framework package now compatible with Astro 5 projects using Vite 5.x

### Fixed
- Astro 5 projects with Vite 5.4.21+ can now install `@storybook-astro/framework` without peer dependency conflicts

## [1.0.1] - 2026-03-24

### Fixed
- `storybook dev` now works correctly with fresh npm installs — previously produced a `Failed to load astro-prerendered-stories.json. Received 404 Not Found` error or a blank "Astro Component / requires server-side rendering" placeholder
- Added `@storybook-astro/renderer` to Vite `optimizeDeps.exclude` in the framework preset, preventing esbuild pre-bundling from stripping `import.meta.hot` out of the renderer chunk
- Changed `getViteHot()` in the renderer to access `import.meta.hot` directly rather than via an intermediate variable — Vite's `importAnalysis` plugin detects hot usage by static analysis on the literal `import.meta.hot` string; the previous indirect pattern compiled by tsup was invisible to this analysis
- `renderAstroToCanvas` now catches a prerendered stories fetch failure gracefully and falls through to HMR rendering with a clear console warning, instead of crashing with a confusing network error (defensive fallback)

## [1.0.0] - 2026-03-24

### Added
- Stable 1.0.0 release with production-ready Storybook Astro framework
- Full support for Astro 5 (5.5.3+) and Astro 6
- Multi-framework support: React, Vue, Svelte, Solid, Preact, Alpine.js
- Server-side rendering with middleware pipeline
- Portable stories (composeStories) for vitest integration
- Comprehensive testing utilities and framework integration helpers

### Changed
- Framework now production-ready after extensive beta testing and monorepo restructuring
- Improved documentation and Getting Started guide
- Enhanced website with component demos across all frameworks

## [0.1.0-beta.13] - 2026-02-18

### Changed
- Documentation and website updated to reflect support for both Astro 5 (5.5.3+) and Astro 6 Beta
- Framework package description, README, Getting Started guide, and root README now list Astro 5 + 6

## [0.1.0-beta.12] - 2026-02-17

### Changed
- Migrated repository from `lukemcd/storybook-astro` to `storybook-astro/storybook-astro`
- Restructured as a monorepo with Yarn workspaces (`packages/@storybook-astro/*`, `apps/*`)
- Marketing website separated into `apps/website/`
- Storybook demo/test project moved to `apps/sandbox-astro6/`
- Added Astro 5 sandbox (`apps/sandbox-astro5/`) for cross-version compatibility testing
- Root `package.json` stripped to monorepo config with shared devDeps only

### Added
- Getting Started guide (`docs/GETTING_STARTED.md`) with detailed story file and Astro slots documentation
- Package README for npm display
- `findPackageDir` helper in `cjsInteropPlugin` for monorepo-aware `node_modules` resolution

### Fixed
- `cjsInteropPlugin` now walks up from `process.cwd()` to find hoisted packages in monorepo structure
- ESLint config updated for monorepo paths and Svelte parser compatibility
- CI workflow updated with workspace-based builds and `timeout` for hung Storybook processes
- Website build fixes: resolved missing assets, styles, and README path for monorepo layout

## [0.1.0-beta.7] - 2026-02-16

### Fixed
- Ensure `integrations ?? []` guard survives tsup compilation (default parameter was stripped)

## [0.1.0-beta.6] - 2026-02-16

### Fixed
- Handle undefined `integrations` option — Storybook now starts without requiring integrations in framework options
- Add `@storybook/builder-vite` to install instructions

## [0.1.0-beta.5] - 2026-02-16

### Fixed
- Use `npm publish` compatible version for `@storybook-astro/renderer` dependency (was `workspace:*` which only Yarn resolves)

## [0.1.0-beta.4] - 2026-02-16

### Fixed
- Remove wildcard `*` hard dependencies (react, vue, svelte, etc.) from framework package that caused install failures — these are peer dependencies only

## [0.1.0-beta.3] - 2026-02-16

### Fixed
- Astro 6 peer dependency fix was missing from beta.2 publish due to branch sync issue

## [0.1.0-beta.2] - 2026-02-16

### Fixed
- Astro 6 peer dependency compatibility — `astro` peer dep now accepts `^5.5.3 || ^6.0.0-beta.0`
- All `@astrojs/*` integration peer deps updated for Astro 6 beta versions

### Added
- `yarn lint` and `yarn lint:fix` scripts
- Versioning and branching strategy documentation (`docs/VERSIONING.md`)
- Storybook docs panel typography overrides for light background readability
- Mobile hamburger navigation for the website

### Changed
- Accordion components updated to dark theme styling across all 7 frameworks
- Website "Components Demo" renamed to "Sample Components"
- Navigation reordered: About, Contribute, Sample Components, Storybook Demo
- About page text contrast improved (`#c9d1d9` for paragraphs/lists, styled inline code and code blocks)

## [0.1.0-beta.1] - 2025-06-15

### Added
- Astro 6 component rendering in Storybook via the Container API
- Multi-framework support: React, Vue, Svelte, Solid, Preact, Alpine.js
- Server-side rendering with middleware pipeline
- Portable stories (`composeStories`) for vitest integration
- Testing utilities (`testStoryRenders`, `testStoryComposition`)
- Framework integration helpers with glob-based routing
- Astro website with component demos and documentation
- Header and Footer components with configurable props and Storybook controls
- Contribute page and CONTRIBUTING.md with branching strategy

### Notes
- Requires Astro 6 (beta) and Storybook 8.6+
- This is the first public beta release under the `@storybook-astro` organization

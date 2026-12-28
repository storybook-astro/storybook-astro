---
title: Roadmap
description: What shipped in Storybook Astro 2.0, and the features and fixes planned after it.
---

This page lists what's planned for Storybook Astro. Each item links to the GitHub issue that tracks it.

## 2.0

2.0.0 shipped on December 5, 2026. It moves builds to `astro build` and supports Astro 6 and 7, with Storybook 10 and 11. [Storybook Astro 1.x](/getting-started/requirements/#storybook-astro-1x) stays available for Astro 5 projects. The [2.0 milestone](https://github.com/storybook-astro/storybook-astro/milestone/4) lists the work, and the [migration guide](/guides/migrating-to-2/) covers what to change when you upgrade.

### Builds through `astro build`

✅ **Done** · [Issue #423](https://github.com/storybook-astro/storybook-astro/issues/423), [Issue #156](https://github.com/storybook-astro/storybook-astro/issues/156)

`storybook build` now builds Astro stories with a real Astro build of a generated app, in both static and server mode: one page per story file in server mode, and one page per set of components the stories render in static mode. Astro handles what Storybook Astro used to reimplement: component CSS, `url()` assets, islands, scripts, fonts and images, the way your own site gets them. In server mode the render app deploys with Astro's own adapters (`@astrojs/node`, `@astrojs/vercel` and so on), and Controls stay live for Astro stories in the deployed Storybook. A server build also runs on Cloudflare Workers with `@astrojs/cloudflare`, as far as `wrangler dev` and a `wrangler deploy --dry-run` show ([Deploying to Cloudflare](/reference/configuration/#deploying-to-cloudflare)).

A built Storybook also works under a subpath (in server mode, except for server islands and actions). A project that defines actions needs 2.2 or later ([#437](https://github.com/storybook-astro/storybook-astro/issues/437)).

### Supported versions

✅ **Done** · [Issue #433](https://github.com/storybook-astro/storybook-astro/issues/433), [Issue #318](https://github.com/storybook-astro/storybook-astro/issues/318), [Issue #321](https://github.com/storybook-astro/storybook-astro/issues/321), [Issue #442](https://github.com/storybook-astro/storybook-astro/issues/442)

- Storybook 10 and 11, as since [1.16.0](#storybook-11-support). CI runs on Storybook 11, and on Storybook 10.6 in a separate job
- Node 22.19 and later, or 24 and later
- Astro 6 and 7: the current Astro major and the one before. Astro 5, Vite 6 and Node 20 stay on [1.x](/getting-started/requirements/#storybook-astro-1x).

The [version support policy](/reference/version-support/) says how long each version is supported, and the [migration guide](/guides/migrating-to-2/) lists everything 2.0 removed.

### Install with `npm create storybook`

✅ **Done** · [Issue #409](https://github.com/storybook-astro/storybook-astro/issues/409)

On Storybook 11, `npm create storybook` recognizes Astro and sets up the framework, the builder, the config files and the scripts. See [Installation](/getting-started/installation/).

### Live Code panel snippets

✅ **Done** · [Issue #444](https://github.com/storybook-astro/storybook-astro/issues/444)

On Storybook 11, an Astro story's snippet in the Code panel, Show code and `<Source>` blocks follows Controls, in `storybook dev` and in a built Storybook. See [Showing component source](/writing-stories/controls/#showing-component-source).

## 2.1

✅ **Done** · [2.1 milestone](https://github.com/storybook-astro/storybook-astro/milestone/5)

2.1 is a fixes release, shipped early so projects keep working on Storybook 11.0.8.

- **Integrations from `astro.config` in dev** ([Issue #456](https://github.com/storybook-astro/storybook-astro/issues/456)): `storybook dev` and component tests use the UI framework integrations in your `astro.config`, as builds already did, so `framework.options.integrations` is optional. A project set up with `npm create storybook` renders React, Vue, Svelte, Preact, Solid and Alpine.js islands with no Storybook-side setup.
- **Storybook 11.0.8** ([Issue #460](https://github.com/storybook-astro/storybook-astro/issues/460)): props tables, the components manifest and story snippets keep working with Storybook 11.0.8's new docgen provider API.
- **Wrapped `@slot` comments** ([Issue #458](https://github.com/storybook-astro/storybook-astro/issues/458)): the props table reads an `@slot` description that Prettier wrapped in its braces, or that runs across several lines.
- **Public types** ([Issue #405](https://github.com/storybook-astro/storybook-astro/issues/405)): the framework's published types no longer need `@types/sanitize-html` installed in your project.

## 2.2

✅ **Done** · [2.2 milestone](https://github.com/storybook-astro/storybook-astro/milestone/12)

2.2.0 shipped on December 28, 2026.

- **Astro panel** ([Issue #162](https://github.com/storybook-astro/storybook-astro/issues/162)): an "Astro" tab next to Controls shows a story's server HTML, islands, stylesheets and render time, with no setup. See the [Astro Panel guide](/guides/astro-panel/).
- **One place to edit slots** ([Issue #311](https://github.com/storybook-astro/storybook-astro/issues/311)): Docs and Controls hide the `slots` row when every slot a story fills has its own text control. See [Slots](/writing-stories/controls/#slots).
- **Astro actions** ([Issue #437](https://github.com/storybook-astro/storybook-astro/issues/437)): `storybook dev`, `storybook build` and component tests work in a project that defines actions.
- **`@astrojs/mdx` and Starlight** ([Issue #422](https://github.com/storybook-astro/storybook-astro/issues/422)): Storybook works when `astro.config` includes them, with a few [limits](/guides/troubleshooting/#mdx-and-starlight).

## 2.3

The [2.3 milestone](https://github.com/storybook-astro/storybook-astro/milestone/14) lists the work.

### Server-mode Live Demo on Cloudflare

📋 **Planned** · [Issue #449](https://github.com/storybook-astro/storybook-astro/issues/449)

The website's Live Demo moves to the Astro 7 server-mode app on Storybook 11, deployed to Cloudflare Workers, so Controls stay live for Astro stories in the demo.

### Server mode tested on real hosts

📋 **Planned** · [Issue #453](https://github.com/storybook-astro/storybook-astro/issues/453)

Server-mode Storybooks are deployed to Vercel, Cloudflare and Netlify and tested there, not only under Node. Netlify joins the server-mode docs once it's verified.

### Server-mode CSS

📋 **Planned** · [Issue #438](https://github.com/storybook-astro/storybook-astro/issues/438)

In server mode, a story ships only the CSS of the components it renders, as in dev and static builds.

### A starter story after `npm create storybook`

📋 **Planned** · [Issue #157](https://github.com/storybook-astro/storybook-astro/issues/157)

`npm create storybook` sets up Astro projects but writes no example story for them. Since 2.1 the UI framework integrations need no setup, so a starter story is what's left.

## Later

These are planned without a release yet.

### Settings from `astro.config` in dev

📋 **Planned** · [Issue #424](https://github.com/storybook-astro/storybook-astro/issues/424)

Since 2.1, Storybook uses the UI framework integrations in your `astro.config`. In dev, the rest of the config is still read only in part: this work applies it all, such as aliases, `vite.css`, markdown and image settings. (Static and server builds already use your whole `astro.config`.)

### Faster, cancellable renders in dev

📋 **Planned** · [Issue #425](https://github.com/storybook-astro/storybook-astro/issues/425), [Issue #426](https://github.com/storybook-astro/storybook-astro/issues/426)

Dev renders move from Vite's HMR channel to an HTTP request, so a render you navigate away from is cancelled and errors report clearly. Dev, tests and `@storybook/addon-vitest` share one internal Vite server.

### Render Performance

📋 **Planned** · [Issue #164](https://github.com/storybook-astro/storybook-astro/issues/164)

The HTTP render transport above adds cancellation. Further work, such as preloading stories during idle time, builds on it. The issue links the design notes.

### More Astro Features

Now that builds render stories as real Astro pages, some of these may come within reach. Each is reassessed as the releases above ship:

- **Content collections in dev** (`astro:content`, [Issue #166](https://github.com/storybook-astro/storybook-astro/issues/166))
- **API routes**
- **Middleware and environment variables** (`astro:env`)
- **Internationalization** (i18n routing)
- **View Transitions**

## Recently Completed

The [changelog](/reference/changelog/) lists every release.

### Storybook 11 Support

**Shipped in**: 1.16.0

Storybook Astro works on Storybook 11 as well as Storybook 10, including the Storybook 11 builds of `storybook-solidjs-vite`. Storybook 11 needs Node 22.12 or later.

**Tracking**: [Issue #205](https://github.com/storybook-astro/storybook-astro/issues/205)

### Props and Story Docs for AI Agents

**Shipped in**: 1.16.0, on by default on Storybook 11 since 1.17.0

With the Docgen Server and the components manifest on, AI agents using `@storybook/addon-mcp` get each Astro component's props and slots, and each story's description and an Astro snippet.

**Tracking**: [Issue #353](https://github.com/storybook-astro/storybook-astro/issues/353), [Issue #354](https://github.com/storybook-astro/storybook-astro/issues/354), [Issue #214](https://github.com/storybook-astro/storybook-astro/issues/214)

**Documentation**: See [Components manifest and AI agents](/writing-stories/controls/#components-manifest-and-ai-agents)

### Slots in Docs and Controls

**Shipped in**: 1.15.0

The Docs props table lists the slots an Astro component accepts in a **Slots** section, with descriptions from `{/* @slot … */}` comments, even when no story fills them. Each slot also gets a text control in the Controls panel, so slot HTML can be edited without the `args.slots` JSON editor.

**Tracking**: [Issue #188](https://github.com/storybook-astro/storybook-astro/issues/188), [Issue #203](https://github.com/storybook-astro/storybook-astro/issues/203)

**Documentation**: See [Controls & ArgTypes](/writing-stories/controls/#slots) and the [Slots guide](/writing-stories/slots/#slots-in-docs-and-controls)

### Component CSS Ships With Each Story

**Shipped in**: 1.15.0

A story now gets the CSS an Astro page would: each `<style>` block, compiled and scoped by your installed Astro version (`<style lang="scss">` included), and the stylesheets imported by the components it renders and the modules they import (plain CSS, Sass, CSS Modules, plugin virtual stylesheets), and the `<style>` blocks of server-rendered Vue and Svelte components. This works in dev, static builds and server mode. Before 2.0, `url()` assets in that CSS returned 404 in server mode ([#305](https://github.com/storybook-astro/storybook-astro/issues/305)); server mode now builds them with `astro build`. The CSS goes into the preview's `<head>`, and stories on a Docs page that ship the same CSS share one copy.

**Tracking**: [Issue #189](https://github.com/storybook-astro/storybook-astro/issues/189), [Issue #223](https://github.com/storybook-astro/storybook-astro/issues/223), [Issue #224](https://github.com/storybook-astro/storybook-astro/issues/224), [Issue #234](https://github.com/storybook-astro/storybook-astro/issues/234)

**Documentation**: See the [Styling guide](/guides/styling/) and [Styles missing or wrong](/guides/troubleshooting/#styles-missing-or-wrong)

## Known Limitations

- **Astro components in static builds** are pre-rendered with each story's args — the Controls panel is automatically disabled for these stories in static builds (framework components remain fully interactive)
- **Client-side behavior** of Astro components can't be tested with portable stories, since happy-dom doesn't run their scripts. Use the [Storybook Test addon](/guides/testing/) or end-to-end tests (Playwright, Cypress)
- **Circular component references** are not yet detected or prevented when passing components as props
- **Module hot-reloading** with nested component references may require manual refresh in some cases
- **Function args are not supported for Astro component stories** — args are serialized to the server (over Vite HMR in dev, to the render API in server builds, at build time in static builds), so function values (callbacks, render functions) cannot be passed. Astro components rarely need function props, but if yours does, consider wrapping the logic server-side or delegating to a framework component.

## Feature Support

### Astro Features

This table tracks compatibility of Astro's built-in framework features with Storybook Astro.

| Feature | Status | Description |
|---------|--------|-------------|
| Component Rendering | ✅ Supported | Core Astro component rendering in Storybook |
| Props & Slots (strings) | ✅ Supported | Passing data as props and HTML-string content to slots |
| Scoped Styles | ✅ Supported | `<style>` blocks, compiled and scoped by your installed Astro version, and stylesheets imported by the components a story renders and the modules they import, CSS Modules, Vue and Svelte style blocks and plugin virtual stylesheets included |
| UI Framework Components | ✅ Supported | Astro components and client-side UI components render together (React, Vue, Svelte, Preact, Solid, Alpine.js) |
| Client Directives | ✅ Supported | `client:load`, `client:only`, etc. for framework components |
| Static Builds | ✅ Supported | `storybook build` with build-time pre-rendering of Astro component stories (default mode) |
| Server Builds | ✅ Supported | `renderMode: 'server'` renders stories on request in an Astro app built with `astro build` and your Astro adapter. See [`server`](/reference/configuration/#server) |
| `astro:assets` (Image) | ✅ Supported | Components using `<Image>` render correctly. Import image assets as `ImageMetadata` and pass as props. [See Images guide](/guides/images/) |
| Font Provider API | 🚧 Partial | `<Font>` component renders with provider-resolved URLs (Google, Bunny, Fontsource) in dev, static and server builds. Missing in dev: the `local` provider. Missing in dev and static builds, for families the preview's head defines: preload links, Capsize fallback metrics, font file emission. [See Styling guide](/guides/styling/#astro-font-provider-api) |
| Nested Components (Template) | ✅ Supported | Components using other Astro components in templates render correctly |
| Nested Components (Props) | ✅ Supported | Pass Astro component factories as props (e.g. `args: { Icon: MyIcon }`). See [Props guide](/writing-stories/props/) |
| Nested Components (Slots) | ✅ Supported | Pass Astro component factories as slot content (e.g. `slots: { default: ChildComponent }`). See [Slots guide](/writing-stories/slots/) |
| View Transitions | ❌ Not Supported | Astro's View Transitions API (`<ClientRouter />`) |
| Content Collections | 🚧 Partial | `astro:content` works in static and server builds, which read your `content.config`; not yet in dev ([#166](https://github.com/storybook-astro/storybook-astro/issues/166)) |
| Middleware | ❌ Not Supported | Astro's middleware system for request/response handling |
| API Routes | ❌ Not Supported | Server endpoints (`/pages/api/*` routes) |
| Server Islands | 🚧 Partial | `server:defer` works in server builds (not under a subpath) and renders in place in static builds |
| Actions | 🚧 Partial | Components that import `astro:actions` render in dev, static and server builds. Calling one from the browser works only in server builds that set [`server.actions`](/reference/configuration/#server), and submitting a plain form to one doesn't work |
| Environment Variables | ❌ Not Supported | `astro:env` module for managing environment variables |
| Database Integration | ❌ Not Supported | Astro DB and database utilities |
| Internationalization (i18n) | 🚧 Partial | `astro:i18n` helpers work in static and server builds, with your locales; no i18n routing |
| Prefetch | ❌ Not Supported | Links in a story aren't prefetched. A component can import `prefetch()` from `astro:prefetch`, and calling it does nothing |
| Dev Toolbar | ❌ Not Supported | Development toolbar integrations |
| Markdown/MDX Features | ❌ Not Supported | Advanced markdown processing beyond basic rendering |
| Adapters | ✅ Supported | Server mode deploys with Astro's own adapters (Node, Vercel). Cloudflare Workers works as far as `wrangler dev` shows, with a few settings; it hasn't been deployed for real. See [`server`](/reference/configuration/#server) and [Deploying to Cloudflare](/reference/configuration/#deploying-to-cloudflare) |

**Legend**: ✅ Supported | 🚧 Partial/In Progress | 📋 Planned | ❌ Not Supported

### Storybook Features

This table tracks compatibility of Storybook's built-in features when used with Astro components.

| Feature | Status | Description |
|---------|--------|-------------|
| Stories (CSF) | ✅ Supported | Component Story Format for defining stories |
| Args & Controls | ✅ Supported | Interactive controls for component props, and a text control for each slot (dev and server builds for Astro components; pre-rendered in static builds) |
| Actions | ✅ Supported | Log user interactions and events |
| Docs (Autodocs) | ✅ Supported | Automatic documentation pages, with props tables generated from frontmatter JSDoc and a Slots section listing each slot |
| Docs (MDX) | ✅ Supported | Custom documentation pages with MDX, also with `@astrojs/mdx` or Starlight in `astro.config` ([limits](/guides/troubleshooting/#mdx-and-starlight)) |
| Docs Blocks | ✅ Supported | Pre-built documentation components (Description, Primary, Controls, Stories, etc.) |
| Viewports | ✅ Supported | Responsive design testing with different viewport sizes |
| Backgrounds | ✅ Supported | Test components against different background colors |
| Measure & Outline | ✅ Supported | Visual debugging tools for spacing and layout |
| Component Description | ✅ Supported | Extracted from the JSDoc above `Props` (or at the top of the frontmatter); `parameters.docs.description.component` still overrides. See [Controls & ArgTypes](/writing-stories/controls/) |
| ArgTypes Documentation | ✅ Supported | Descriptions, types and defaults are extracted from `.astro` frontmatter JSDoc; `argTypes[].description` still overrides. See [Controls & ArgTypes](/writing-stories/controls/) |
| Source Code Display | ✅ Supported | Docs "Show code" and the Code Panel show generated Astro usage (e.g. `<Component prop="value" />`) that follows Controls changes. See [Showing component source](/writing-stories/controls/#showing-component-source) |
| Decorators | ✅ Supported | Wrapper components/HTML for stories, in global/component/story positions. See [Decorators guide](/writing-stories/decorators/) and [design record](https://github.com/storybook-astro/storybook-astro/blob/develop/docs/specs/decorators.md) |
| Portable Stories | ✅ Supported | `composeStories`, `composeStory`, `setProjectAnnotations` for testing |
| Portable Stories Testing (Vitest) | ✅ Supported | Test stories with `@storybook-astro/framework/testing`'s `composeStories`/`renderStory` and Vitest, outside Storybook |
| Storybook Test Addon (`@storybook/addon-vitest`) | ✅ Supported | Runs stories as Vitest browser tests on Astro 6 and 7. See the [Testing guide](/guides/testing/) |
| Play Functions | ✅ Supported | Works for both framework and Astro component stories, in the dev canvas and under the Storybook Test addon. One caveat on Controls changes; see [Play functions and Controls changes](/guides/testing/#play-functions-and-controls-changes) |
| Interactions Panel | ✅ Supported | Debug play function interactions |
| Accessibility Addon | ✅ Supported | Automated accessibility testing with a11y addon |
| Theming | ✅ Supported | Storybook UI theming and customization |
| Multi-framework | ✅ Supported | Mix Astro and framework components (React, Vue, Svelte, etc.) in one Storybook |
| TypeScript | ✅ Supported | Full TypeScript support for stories and configuration |
| Hot Module Replacement | ✅ Supported | Live updates during development |
| Static Build | ✅ Supported | Build static documentation site with `storybook build` |

**Legend**: ✅ Supported | 🚧 Partial/Manual | 📋 Planned | ❌ Not Supported | 🚫 Blocked (Upstream)

## Contributing

Interested in working on any of these roadmap items? Check the [GitHub issues](https://github.com/storybook-astro/storybook-astro) for ongoing discussions and collaboration opportunities, or see the `AGENTS.md` file in the repository for development guidance.

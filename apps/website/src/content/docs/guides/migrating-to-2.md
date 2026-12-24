---
title: Migrating from 1.x to 2.0
description: What changed in Storybook Astro 2.0 and what to do about it when you upgrade from 1.x.
---

Storybook Astro 2.0 moves builds to `astro build`, supports Astro 6 and 7 with Storybook 10 and 11, and drops what only older setups needed. Most projects change a version or two. Server mode needs the most work, and an Astro 5 or Node 20 project stays on 1.x.

The [changelog](/reference/changelog/) has the full entry for each change. This page says what to do about each.

## Breaking changes

| Change | You're affected if | What to do |
| --- | --- | --- |
| [Astro 6 or 7 required](#astro-6-or-7-required) | You're on Astro 5 or Vite 6 | Upgrade Astro, or stay on 1.x |
| [Node 22.19+ or 24+ required](#node-2219-or-24-required) | You're on Node 20, or Node 22 below 22.19 | Upgrade Node, or stay on 1.x |
| [Server mode builds with `astro build`](#server-mode-builds-with-astro-build) | You use `renderMode: 'server'` | Pass an Astro adapter as `server.adapter` |
| [`server.serverUrl` is gone](#serverserverurl-is-gone) | You set `server.serverUrl` or `STORYBOOK_ASTRO_SERVER_URL` | Serve the render API from the Storybook origin, or stay on 1.x |
| [Static builds render with `astro build`](#static-builds-render-with-astro-build) | You use static builds (the default) | Check your built Storybook; usually nothing to change |
| [`vitestPatchForSolidJs` is removed](#vitestpatchforsolidjs-is-removed) | Your Vitest config calls it | Delete the call and the import |
| [`RenderPromise` is no longer exported](#renderpromise-is-no-longer-exported) | You import it from `@storybook-astro/renderer/types` | Define the type in your own code |

## Before you upgrade

1. Check your versions against the [requirements](/getting-started/requirements/): Node, Astro, Vite and Storybook.
2. Note whether you use `renderMode: 'server'`. If you do, pick the Astro adapter you deploy with.
3. Search your project for `vitestPatchForSolidJs`, `RenderPromise`, `serverUrl` and `STORYBOOK_ASTRO_SERVER_URL`.

Then update the packages:

```bash
npm install -D @storybook-astro/framework@2
```

Keep `storybook` and `@storybook/builder-vite` at the same version as each other. Storybook 10 and 11 both work with 2.0, so you don't have to upgrade Storybook in the same step. A project on a Storybook 11 prerelease (beta or rc) has to move to stable 11.0.0 or later first, because the peer range is now `^10.0.0 || ^11.0.0`, which no prerelease satisfies, and `npm install` fails with `ERESOLVE`.

## Astro 6 or 7 required

Astro 5 and Vite 6 are no longer supported. Storybook Astro 2.0 supports Astro 6 (Vite 7) and Astro 7 (Vite 8). The peer ranges also drop the integration majors that only Astro 5 uses: `@astrojs/alpinejs` 0.4, `@astrojs/preact` 4, `@astrojs/react` 4, `@astrojs/solid-js` 5, `@astrojs/svelte` 7 and `@astrojs/vue` 5. Upgrade them along with Astro.

Storybook also stops looking for `astro.config.cjs` and `astro.config.cts`, which only Astro 5 reads.

If your project can't leave Astro 5, stay on 1.x: `npm install -D @storybook-astro/framework@1`. See [Storybook Astro 1.x](/getting-started/requirements/#storybook-astro-1x) and the [version support policy](/reference/version-support/).

## Node 22.19+ or 24+ required

Both packages now need Node.js 22.19.0 or later on Node 22, or Node 24 and later. Node 20 worked with Astro 5 and with Astro 6.0.0 to 6.0.5, and it stays on 1.x. Recent Astro 7 releases may need a newer Node 22 still, so check the `engines` field of the Astro version you use.

## Server mode builds with `astro build`

In 1.x, `storybook build` with `renderMode: 'server'` produced a small Hono render server. In 2.0 it generates an Astro app with one render page per story file and builds it with `astro build`, using your project's `astro.config` and the Astro adapter you give it. The Storybook UI is the app's public directory and the render API is at `api/render` next to it, so one deployment serves both.

**What to change:** pass the adapter as `server.adapter`. It's required.

```javascript
// .storybook/main.js
import node from '@astrojs/node';

export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      renderMode: 'server',
      server: {
        adapter: node({ mode: 'standalone' }),
      },
    },
  },
};
```

Install the adapter at the version that matches your Astro version. With `@astrojs/node` in standalone mode you start the server with `node storybook-server/server/entry.mjs`; `@astrojs/vercel` writes `.vercel/output/`. Where the output goes depends on the adapter, so see [what the server build does](/reference/configuration/#what-the-server-build-does). Cloudflare Workers needs a few more settings: see [Deploying to Cloudflare](/reference/configuration/#deploying-to-cloudflare).

Things that behave differently from 1.x:

- **The render app's settings.** It takes its Vite plugins, aliases and integrations from `astro.config`, combined with `framework.options.integrations` as in dev. It doesn't build your site's `src/pages`, ignores `base`, `trailingSlash`, `build.assetsPrefix` and `redirects`, and doesn't run your middleware.
- **Renders run one at a time per server process**, because a story's module mocks replace a module's exports for the length of its render.
- **Module mocks have rules.** A module passed to `mock()` in your story rules must be a string literal, and the helper must be called `mock`, since the build reads them from those files. A module loads once per server process, so a value it computes at its top level from a mocked function keeps what its first load got. The full list is under [`storyRules`](/reference/configuration/#storyrules).
- **Sessions use memory.** The render app replaces your `session` setting with a memory driver (unless it's `false`) and ignores an integration's `session` change, so an adapter such as `@astrojs/cloudflare` adds no `SESSION` KV binding. A component that calls `Astro.session` gets memory that lasts as long as the server process.
- **What now works.** `<Font>` no longer throws `FontFamilyNotFound` in server builds, assets that component CSS loads with `url()` no longer return 404, and `getCollection()`, `getLiveCollection()` and actions find your `content.config`, `live.config` and actions file. A built Storybook also works under a subpath (server islands and actions excepted). A project that defines actions needs 2.2 or later ([#437](https://github.com/storybook-astro/storybook-astro/issues/437)), where requests that call an action are refused unless you set [`server.actions`](/reference/configuration/#server).

## `server.serverUrl` is gone

The snapshot render server is removed, with `framework.options.server.serverUrl`, `STORYBOOK_ASTRO_SERVER_URL` and the generated Hono app in `storybook-server/index.js`. The render API is part of the Astro-built app and always runs on the Storybook origin. Storybook warns when either setting is still there.

**What to change:** delete both settings. If you need the render server on a different origin from the Storybook UI, stay on 1.x.

## Static builds render with `astro build`

Static builds (`renderMode: 'static'`, the default) also render Astro stories with `astro build` now. Each story is composed with its args and decorators as before, then rendered by a generated Astro app built with your project's `astro.config` and `output: 'static'`. Astro compiles each story's styles, scripts, islands, images and fonts as it would for a page of your site.

**What to change:** usually nothing. Check these when you compare a built Storybook with 1.x:

- Small scripts and images may be inlined, as Astro and Vite do on your site.
- Story files are found from where `storybook build` runs, so `storybook build -c apps/site/.storybook` from a monorepo's root works.
- A `server:defer` component renders in place at build time, since a static Storybook has no server to fetch it from.
- Story rules and module mocks apply as in server builds, with the same `mock()` limits.

## `vitestPatchForSolidJs` is removed

`vitestPatchForSolidJs` is no longer exported from `@storybook-astro/framework/vitest`. It was deprecated in 1.14.0: Astro components with Solid children render under Vitest without it, and `defineConfig` stopped adding it then.

**What to change:** if your Vitest setup still adds it to an Astro `integrations` list, remove that call and the import. Nothing replaces it.

## `RenderPromise` is no longer exported

`RenderPromise` is removed from `@storybook-astro/renderer/types`. It described the framework's internal dev render requests, and nothing in the renderer used it.

**What to change:** if you imported it, define the type in your own code.

## Docgen Server on Storybook 11

On Storybook 11 the Docgen Server and the components manifest are on by default, as they are for React and Vue. AI agents using `@storybook/addon-mcp` get each Astro component's description, props, slots and story snippets without configuration. This has been the default since 1.17.0, so it isn't new in 2.0 if you're on 1.17 or later. If you're coming from an earlier 1.x release, it's new for you. On Storybook 10.6 it stays opt-in.

The Docgen Server stays off in a project that sets a custom `docgen.propFilter`, or `docgen: false`, or has no usable TypeScript. Turn it off yourself with `features: { docgenServer: false }`. See [Components manifest and AI agents](/writing-stories/controls/#components-manifest-and-ai-agents) and [Moving extraction off the dev server](/writing-stories/controls/#moving-extraction-off-the-dev-server).

## Changes that need no action

- **Storybook 10 and 11.** 2.0 accepts both, and doesn't require Storybook 10.6 or later. (A project on a Storybook 11 prerelease does need to act: see [Before you upgrade](#before-you-upgrade).)
- **The Vue integration** no longer stubs `virtual:@astrojs/vue/app`, the module name only `@astrojs/vue` 5 (Astro 5) imports. `@astrojs/vue` 6 and 7.0–7.1.2 import `virtual:astro:vue-app`, which is still stubbed.

## After you upgrade

1. Run `storybook dev` and open a few stories.
2. Run `storybook build` and check the output, and for server mode, run it with your adapter's start command or `wrangler dev`.
3. Run your Vitest stories if you test with [portable stories](/guides/testing/).

If something that worked on 1.x breaks and isn't listed here, [open an issue](https://github.com/storybook-astro/storybook-astro/issues).

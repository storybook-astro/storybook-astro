---
title: Configuration Reference
description: Complete reference for Storybook Astro configuration options.
---

## `.storybook/main.js`

The main Storybook configuration file. Storybook Astro uses the standard Storybook configuration format with framework-specific options.

### Basic configuration

```javascript
export default {
  stories: ['../src/**/*.stories.@(js|jsx|ts|tsx)'],
  framework: {
    name: '@storybook-astro/framework',
    options: {},
  },
};
```

### Framework options

The `options` object accepts the following properties:

#### `integrations`

Optional. An array of framework integration instances. Each integration configures a UI framework (React, Vue, etc.) to work within Storybook alongside Astro components.

Without it, Storybook uses the UI framework integrations in your `astro.config` (`@astrojs/react`, `@astrojs/vue`, `@astrojs/svelte`, `@astrojs/preact`, `@astrojs/solid-js` and `@astrojs/alpinejs`), with their `include` and `exclude` options, in `storybook dev`, `storybook build` and component tests. List an integration here to give Storybook different options: it replaces the `astro.config` integration for the same framework, and the others still come from `astro.config`.

A story that sets `parameters.renderer` needs that framework's Storybook renderer (`@storybook/react` and so on). For an integration taken from `astro.config`, a missing renderer fails only those stories, with a message naming the package to install.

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

#### `resolveFrom`

Optional directory path to resolve Astro and framework integrations from. Useful when your Storybook is configured in a different directory than your project root (e.g., monorepos, monorepo workspaces).

Default: the folder that holds your Storybook config directory (the parent of `.storybook`)

```javascript
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      resolveFrom: '/path/to/project-root',
    },
  },
};
```

**Use case**: When running Storybook from a subdirectory or when Astro versions differ between projects:

```javascript
// Monorepo with separate Storybook for Astro 6 and Astro 7
// In workspace A (Astro 6)
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      resolveFrom: '/monorepo/packages/astro6-app',
    },
  },
};

// In workspace B (Astro 7)
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      resolveFrom: '/monorepo/packages/astro7-app',
    },
  },
};
```

#### `sanitization`

Controls HTML sanitization for incoming story `args` and `slots` before Astro component rendering.

Sanitization is enabled by default with conservative `sanitize-html` defaults.

- **`enabled`** - Optional boolean. Set to `false` to disable sanitization entirely (YOLO mode).
- **`args`** - Optional array of dot-path patterns to sanitize in `args` (for example: `['content', 'items.*.description']`). Default: `[]`.
- **`slots`** - Optional array of dot-path patterns to sanitize in `slots`. Default: `['**']` (all slot strings).
- **`sanitizeHtml`** - Optional [`sanitize-html` options](https://www.npmjs.com/package/sanitize-html) object for custom allowlists/transforms.

```javascript
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      sanitization: {
        enabled: true,
        args: ['content', 'items.*.description'],
        slots: ['**'],
        sanitizeHtml: {
          allowedTags: ['p', 'strong', 'em', 'a', 'ul', 'li'],
          allowedAttributes: {
            a: ['href', 'target', 'rel'],
          },
        },
      },
    },
  },
};
```

Disable sanitization explicitly:

```javascript
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      sanitization: { enabled: false },
    },
  },
};
```

#### `renderMode`

Optional string that determines how Astro components are rendered in production builds (`storybook build`). Defaults to **`'static'`**.

- **`'static'`** (default) — Pre-renders all Astro component stories at build time. The fastest option for serving static builds, but Controls are disabled for Astro components since they can't be re-rendered with different args. **Recommended for pure static hosting** (GitHub Pages, Netlify static, Cloudflare Pages, S3, etc.). Works everywhere with no server requirements.
- **`'server'`** — Builds a small Astro app that renders stories on request, so Controls keep working for Astro components in production. `storybook build` builds it with `astro build` and the Astro adapter you pass in `server.adapter`, and the Storybook UI is served from the same deployment. Needs a host that runs your adapter's server output (a Node server, Vercel, Cloudflare Workers and so on), not a static file host.

```javascript
// Default (static mode) - no configuration needed
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      // renderMode defaults to 'static'
    },
  },
};

// Opt into server mode for interactive Astro Controls in production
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

Development mode (`storybook dev`) always uses the HMR-based renderer regardless of this setting.

#### `server`

Server-mode build settings. Only applies when `renderMode: 'server'`.

:::note
2.0 removed `server.serverUrl` and `STORYBOOK_ASTRO_SERVER_URL`: the render API is built into the same Astro app as the Storybook UI and runs on its origin. If you need the render server on another origin, stay on [Storybook Astro 1.x](/getting-started/requirements/#storybook-astro-1x).
:::

- **`adapter`** — Required. The [Astro adapter](https://docs.astro.build/en/guides/on-demand-rendering/) the render app is built with, called as you would in `astro.config`: `node({ mode: 'standalone' })` from `@astrojs/node`, `vercel()` from `@astrojs/vercel`, and so on. Install the adapter version that matches your Astro version. The adapter in your `astro.config` isn't used, since it targets your site rather than Storybook.
- **`authToken`** — Optional token the render API requires on every render request. The preview sends it, and it's in the built preview, so anyone who can open the Storybook can read it; use it to keep other sites from calling the API, not as a secret. To keep the Storybook and its render API private, protect the deployment at the host, such as with Vercel's Deployment Protection or basic auth in front of the Node server.
- **`authHeader`** — Optional HTTP header name for the token. Defaults to `'authorization'`, where the token may also be sent as `Bearer <token>`.
- **`actions`** — Optional. Set it to `true` to let the built Storybook run your project's [Astro actions](https://docs.astro.build/en/guides/actions/) when a component's script or island calls one from the browser. By default, a request that calls an action gets a 403 and the action doesn't run. Components that import `astro:actions`, or call an action with `Astro.callAction()` while they render, don't need it. A plain `<form action={actions.name}>` submit doesn't work in either case: it posts to Storybook's own page, which leaves the story without running the action.

  :::caution
  With `actions: true`, anyone who can open the Storybook can call every action in your project, with whatever database and API credentials the server has. `authToken` doesn't cover actions, and your site's middleware, including any auth in it, doesn't run first. Turn it on only for a Storybook that is protected at the host, or whose actions are safe for anyone to call.
  :::

```javascript
import node from '@astrojs/node';

export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      renderMode: 'server',
      server: {
        adapter: node({ mode: 'standalone' }),
        authToken: process.env.STORYBOOK_ASTRO_SERVER_TOKEN,
        authHeader: process.env.STORYBOOK_ASTRO_SERVER_AUTH_HEADER,
      },
    },
  },
};
```

The preview can also read the token and header at runtime from `STORYBOOK_ASTRO_SERVER_TOKEN` / `globalThis.STORYBOOK_ASTRO_SERVER_TOKEN` and `STORYBOOK_ASTRO_SERVER_AUTH_HEADER` / `globalThis.STORYBOOK_ASTRO_SERVER_AUTH_HEADER`.

##### What the server build does

After the Storybook build, `storybook build` generates an Astro app with one render page per story file and runs `astro build` on it with your project's own `astro.config`, loaded from [`resolveFrom`](#resolvefrom) as in dev and static builds. Astro bundles each story's styles, scripts and islands as it would for a page of your site. The render app:

- takes its Vite plugins, aliases and other settings from `astro.config`, and combines its integrations as dev does: the ones in `framework.options.integrations`, with their options, plus the ones in `astro.config` they don't replace;
- doesn't build your site's `src/pages`, and integrations add no routes or post-build output to it (Starlight's pages, a sitemap);
- leaves out integrations' page scripts (`injectScript('page', …)`), as dev and static renders do, since the preview sets up Alpine and the other UI frameworks itself;
- leaves out your site's routing settings: it's served from `/` with `trailingSlash: 'ignore'`, whatever `base` and `trailingSlash` say, serves its own files whatever `build.assetsPrefix` says and sets Vite's `experimental.renderBuiltUrl` itself (in static builds too), without your `redirects`, and with only your `i18n` locales and default locale, so `astro:i18n` works but adds no locale routes or redirects;
- replaces your `session` setting with a memory driver (unless it is `false`, which stays), since stories rarely need a session store and an adapter such as `@astrojs/cloudflare` would otherwise add a `SESSION` KV binding to provision. An integration's own `session` change is ignored too. A component that calls `Astro.session` gets memory that lasts as long as the server process, not your session store. `@astrojs/cloudflare` also replaces the app's image service and by default adds an `IMAGES` binding to provision; pass `cloudflare({ imageService: 'passthrough' })` to leave it out, and `<Image>` then serves the original file from `/_image` (checked with `wrangler dev`, not a deploy);
- reads your `content.config`, `live.config` and actions files, so components that call `getCollection()`, `getLiveCollection()` or an action find them. Requests from the browser that call an action are refused unless you set [`actions`](#server);
- turns off Astro's `prefetch`, as dev and static builds do. A component can still import `prefetch()` from `astro:prefetch`, and calling it does nothing;
- uses Astro's default `build.format`, whatever your site sets, so browser calls to actions reach them;
- doesn't run your `src/middleware` or middleware an integration adds, as dev and static renders don't, so `Astro.locals` starts empty;
- serves the Storybook UI as its public directory, and the render API at `api/render` next to it.

Where the output goes depends on the adapter. With `@astrojs/node` in standalone mode it's `storybook-server/`, which you start with `node storybook-server/server/entry.mjs` (set `HOST` and `PORT` as for any Astro Node server). `@astrojs/vercel` writes `.vercel/output/`, which `vercel deploy --prebuilt` deploys.

Renders run one at a time in each server process, because a story's module mocks replace a module's exports for the length of its render.

Each story file gets one render page, which imports every Astro component the file and the preview reach, and Astro ships the CSS of a page's imports. So a story also gets the styles of components another story in the same file renders, such as a decorator only one story uses. Scoped styles don't affect markup that isn't there, but `is:global` blocks and stylesheets those components import do. Dev and static builds ship only the CSS of the components a story renders.

##### Serving under a subpath

A Storybook can be served under a subpath behind a reverse proxy that strips it (`location /storybook/ { proxy_pass http://127.0.0.1:4321/; }` in nginx): the preview calls the render API at `./api/render`, relative to `iframe.html`, and the render API makes a story's `/_astro/` URLs relative (text in a story that reads `/_astro/` changes the same way). Server islands (`server:defer`) and actions still call `/_server-islands/` and `/_actions/` at the root of the host, so under a subpath they fail unless the proxy routes those paths to the app too. An image a client script imports as an object (`logo.src`), a root-relative path to a `public/` file (`/logo.svg`, `url(/fonts/a.woff2)`) and a URL built from `import.meta.env.BASE_URL` still point at the root of the host. This applies to static builds too. Without such a proxy, serve Storybook from the root of its host.

##### Deploying to Cloudflare

Server mode builds with `@astrojs/cloudflare` and runs on Cloudflare Workers, with the setup below. It was checked by building `integration/astro7-server` (Astro 7.4, `@astrojs/cloudflare` 14.4, Wrangler 4.171) and running it with `wrangler dev`, where an Astro story, a story with a module mock, a story with a React island and a Controls change all rendered, and a `wrangler deploy --dry-run` succeeded. It hasn't been deployed to Cloudflare for real, and Astro 6 with `@astrojs/cloudflare` 13 and `authToken` on Workers weren't tried.

Install `wrangler` and the `@astrojs/cloudflare` version that matches your Astro version, then pass the adapter with its `imageService` set to `'passthrough'`. Without that, the adapter adds an `IMAGES` binding that a deploy has to provision (see [what the server build does](#what-the-server-build-does)):

```javascript
// .storybook/main.js
import cloudflare from '@astrojs/cloudflare';

export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      renderMode: 'server',
      server: {
        adapter: cloudflare({ imageService: 'passthrough' }),
      },
    },
  },
};
```

A Wrangler config is optional. The adapter reads the one in your project root, merges it into the app it builds, and writes `.wrangler/deploy/config.json` for it, so the commands below need no `--config`. The build also works without one. Adding the `nodejs_compat` flag is still worth it, since a story component or one of its dependencies that imports a Node builtin needs it on Workers:

```jsonc
// wrangler.jsonc, next to package.json
{
  "name": "my-storybook",
  "compatibility_date": "2026-11-01",
  "compatibility_flags": ["nodejs_compat"]
}
```

Build, then run these from the project root:

```sh
npx storybook build
npx wrangler dev      # run it locally to check it
npx wrangler deploy   # deploy the Worker, with the Storybook UI as its static assets
```

The render app uses a memory session driver, so it adds no `SESSION` KV namespace to provision. The build is described in [what the server build does](#what-the-server-build-does).

Two limits:

- **Network mocking with `msw/node` doesn't run on Workers.** A [story rules](#storyrules) file that imports `msw/node` makes every render fail with `The requested module '_http_common' does not provide an export named 'HTTPParser'`, and `nodejs_compat` doesn't fix it. Use module mocks (`mock()`), which work, or keep the rules that use msw out of the build you deploy.
- **A deployed Worker's size is capped by your Cloudflare plan.** The integration fixture's Worker uploaded 2.4 MiB (0.56 MiB gzipped) in the dry run, under the free plan's 3 MiB gzip limit.

#### `fonts`

The Astro font families stories load, in the same shape as `fonts` in `astro.config`. Omit it to use the families in `astro.config`; when set, it replaces them, in dev and in builds. Pass `[]` for none. See [Fonts](/guides/styling/#fonts).

#### `docgen`

Controls the props table and description generated from a component's frontmatter JSDoc. Pass `false` to turn extraction off. See [Turning extraction off](/writing-stories/controls/#turning-extraction-off).

#### `storyRules`

Path to a story rules configuration file that defines per-story API mocks and module replacements, relative to [`resolveFrom`](#resolvefrom). `{ configFile: './path' }` works too.

Useful for mocking external APIs or replacing modules in specific stories:

```javascript
export default {
  framework: {
    name: '@storybook-astro/framework',
    options: {
      storyRules: '.storybook/story-rules.ts',
    },
  },
};
```

**Story rules file** (`.storybook/story-rules.ts`):

```typescript
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { defineStoryRules } from '@storybook-astro/framework/node';

const server = setupServer();
let isListening = false;

function getMswServer() {
  if (!isListening) {
    server.listen({ onUnhandledRequest: 'bypass' });
    isListening = true;
  }

  return server;
}

export default defineStoryRules({
  rules: [
    {
      // Match stories by pattern (e.g., 'components-profile-card--*')
      match: 'components-profile-card--*',
      use: ({ mock }) => {
        const server = getMswServer();

        // Mock API endpoints with Mock Service Worker
        server.use(
          http.get('/api/user', () => {
            return HttpResponse.json({ name: 'Storybook User' });
          })
        );

        // Replace modules for specific stories
        mock('~/lib/feature-flags', './mocks/feature-flags.ts');

        return () => {
          server.resetHandlers();
        };
      },
    },
  ],
});
```

**Available helpers in the `use` callback:**

- **`mock`** — Module replacement function to swap imports
- **`story`** — Story metadata (name, keys, etc.)

In server and static builds, `mock()` replaces imports in the app `storybook build` builds with `astro build`, which has some limits:

- Pass the module to `mock()` as a string literal, written as the components import it, and call the helper `mock` (not `{ mock: stub }`), since the build reads the mocked modules from the rules file and the project modules it imports with a relative path. A story that mocks a module the build didn't find fails to render with an error naming it.
- A mocked npm package is bundled into the render app rather than loaded from `node_modules`, so its imports can be replaced. If your `astro.config` forces it external (`vite.ssr.external`), the build fails rather than call the real package. Node builtins such as `node:fs` can be mocked too.
- A name a module re-exports with `export * from` can't be mocked through that module; the render fails with an error naming it. Mock the module that declares it instead.
- Each module loads once per server process, and a mock replaces its exports only while a story renders. A value a module computes when it loads, such as a top-level `const stars = await fetchStars()`, keeps whatever it got the first time, mocked or not. Call mocked functions while rendering, not at a module's top level.

`use()` can also return a cleanup function. That lets you install and tear down user-owned runtime hooks such as MSW, fetch patches, or test doubles around each story render.

### Integration options

Each integration factory function accepts an options object:

#### `react(options?)`

- **`include`** — Glob pattern(s) for files to compile with React. Example: `['**/react/**']`

#### `vue(options?)`

No required options. All `.vue` files are compiled by default.

#### `svelte(options?)`

No required options. All `.svelte` files are compiled by default.

#### `preact(options?)`

- **`include`** — Glob pattern(s) for files to compile with Preact. Example: `['**/preact/**']`

#### `solid(options?)`

- **`include`** — Glob pattern(s) for files to compile with Solid. Example: `['**/solid/**']`

#### `alpinejs(options?)`

- **`entrypoint`** — Path to an Alpine.js entrypoint file that initializes Alpine and registers plugins/directives.

### `stories`

Standard Storybook `stories` glob pattern. Determines which files are loaded as stories.

```javascript
stories: ['../src/**/*.stories.@(js|jsx|ts|tsx)']
```

## `.storybook/preview.js`

The preview configuration file. Configures the Storybook UI for all stories.

```javascript
const preview = {
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};
export default preview;
```

### `parameters.renderer`

Set on individual stories or at the meta level to delegate rendering to a specific framework renderer instead of rendering the story on Astro's server. The value is the integration's name — `'react'`, `'vue'`, `'svelte'`, `'preact'` or `'solid'` — not the Storybook renderer package:

```javascript
export default {
  component: MyReactComponent,
  parameters: {
    renderer: 'react',
  },
};
```

### `parameters.astroPanel`

Set `disable: true` on a story, a component or the whole project to hide the [Astro tab](/guides/astro-panel/).

## `package.json` scripts

Astro projects already use `dev` and `build` for `astro dev` and `astro build`, so give Storybook its own script names:

```json
{
  "scripts": {
    "storybook": "storybook dev",
    "build-storybook": "storybook build"
  }
}
```

- **`storybook`** — Starts the Storybook development server with live rendering and HMR
- **`build-storybook`** — Builds Storybook: a static site by default, or with [`renderMode: 'server'`](#rendermode), the Storybook UI and its Astro render app

# Astro 6 Server Build

Storybook in server mode (`renderMode: 'server'`): `storybook build` also
builds a render app with `astro build`, using `@astrojs/node` by default or
`@astrojs/vercel` with `build:vercel` (see `.storybook/main.js`).

```bash
# From the repository root:
yarn build:packages

# From this app directory:
yarn build              # Node: storybook-server/
yarn serve              # starts it on http://127.0.0.1:6017
yarn build:vercel       # Vercel: .vercel/output/
yarn test:browser       # builds, starts the Node server and runs Playwright
```

The Vercel project for this app builds from Git with `vercel.json`, which
builds the framework packages first.

See [`server`](../../apps/website/src/content/docs/reference/configuration.md#server)
in the configuration reference.

---
title: Requirements
description: Version requirements for using Storybook Astro.
---

Before installing, ensure your project meets these requirements:

- **Node.js**: 22.19.0+ or 24+. Storybook 10 needs 22.19.0+ on Node 22, and recent Astro 7 releases need 22.23.4+, so check the `engines` field of the Astro version you use. On Node 20, stay on [Storybook Astro 1.x](#storybook-astro-1x)
- **Storybook**: 10.x or 11.x. Install `@storybook/builder-vite` at the same version as `storybook`. Storybook 11.0.8 and later need Storybook Astro 2.1.0 or later: with 2.0.x, props tables, the components manifest and story snippets fail there. Storybook 10 support ends in Storybook Astro 3.0 (see the [version support policy](/reference/version-support/))
- **Astro**: 6.x or 7.x (Astro 5 projects: use [Storybook Astro 1.x](#storybook-astro-1x))
- **Vite**: 7.x (Astro 6) or 8.x (Astro 7)

You can check your Node.js version with:

```bash
node --version
```

:::note
On Storybook 11, `npm create storybook` recognizes Astro and sets the project up. On Storybook 10 it doesn't, so follow the manual steps. Both are in the [Installation](/getting-started/installation/) guide.
:::
## Storybook Astro 1.x

These docs cover Storybook Astro 2.x. Version 1.x is still available. It gets security and critical fixes for Astro 5 users until March 5, 2027, 3 months after 2.0.0 shipped, then none ([version support policy](/reference/version-support/)). Stay on it if your project needs something 2.x dropped:

- **Astro 5 and Vite 6.** 2.x supports Astro 6 and 7 only.
- **A render server on another origin.** In 1.x, server mode's render server can run separately from the Storybook UI (`server.serverUrl`). In 2.x, the render API is built into the same Astro app as the Storybook UI and always runs on its origin.

On Storybook 11, keep 1.x projects below Storybook 11.0.8 (`storybook@~11.0.7` with `@storybook/builder-vite` at the same version). Storybook 11.0.8 changes the docgen API, and 1.x's props tables, components manifest and story snippets fail with it.

Install the latest 1.x release with:

```bash
npm install -D @storybook-astro/framework@1
```

The 1.x documentation is in the [`1.x` branch on GitHub](https://github.com/storybook-astro/storybook-astro/tree/1.x/apps/website/src/content/docs).

See the [Version Compatibility](/how-it-works/version-compatibility/) page for the full support matrix and details on how Storybook Astro stays compatible across Astro 6 and 7.

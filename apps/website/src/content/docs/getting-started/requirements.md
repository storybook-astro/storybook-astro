---
title: Requirements
description: Version requirements for using Storybook Astro.
---

Before installing, ensure your project meets these requirements:

- **Node.js**: 22.19.0+ or 24+. Storybook 10 needs 22.19.0+ on Node 22, and recent Astro 7 releases need 22.23.4+, so check the `engines` field of the Astro version you use. Node 20 is supported only by [Storybook Astro 1.x](#storybook-astro-1x), with Astro 5
- **Storybook**: 10.x, or 11 (betas included). Install `@storybook/builder-vite` at the same version as `storybook`
- **Astro**: 6.x or 7.x (Astro 5 projects: use [Storybook Astro 1.x](#storybook-astro-1x))
- **Vite**: 7.x (Astro 6) or 8.x (Astro 7)

You can check your Node.js version with:

```bash
node --version
```

:::note
`npm create storybook@latest` does not yet recognize Astro as a framework. Use the manual setup described in the [Installation](/getting-started/installation/) guide instead.
:::

## Storybook Astro 1.x

These docs cover Storybook Astro 2.x. Version 1.x is still available and still gets critical fixes. Stay on it if your project needs something 2.x dropped:

- **Astro 5 and Vite 6.** 2.x supports Astro 6 and 7 only.
- **A render server on another origin.** In 1.x, server mode's render server can run separately from the Storybook UI (`server.serverUrl`). In 2.x, the render API is built into the same Astro app as the Storybook UI and always runs on its origin.

Install the latest 1.x release with:

```bash
npm install -D @storybook-astro/framework@1
```

The 1.x documentation is in the [`1.x` branch on GitHub](https://github.com/storybook-astro/storybook-astro/tree/1.x/apps/website/src/content/docs).

See the [Version Compatibility](/how-it-works/version-compatibility/) page for the full support matrix and details on how Storybook Astro stays compatible across Astro 6 and 7.

---
title: Requirements
description: Version requirements for using Storybook Astro.
---

Before installing, ensure your project meets these requirements:

- **Node.js**: 20.16.0+, 22.19.0+, or 24.0.0+ (required for Storybook 10's ESM-only support). Storybook 11 needs 22.12.0+
- **Storybook**: 10.x, or 11 (betas included). Install `@storybook/builder-vite` at the same version as `storybook`
- **Astro**: 6.x or 7.x (Astro 5 projects: use Storybook Astro 1.x)
- **Vite**: 7.x (Astro 6) or 8.x (Astro 7)

You can check your Node.js version with:

```bash
node --version
```

:::note
`npm create storybook@latest` does not yet recognize Astro as a framework. Use the manual setup described in the [Installation](/getting-started/installation/) guide instead.
:::

See the [Version Compatibility](/how-it-works/version-compatibility/) page for the full support matrix and details on how Storybook Astro stays compatible across Astro 6 and 7.

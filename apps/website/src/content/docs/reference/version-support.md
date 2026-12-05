---
title: Version Support
description: Which Astro, Storybook, Vite and Node versions each Storybook Astro release line supports, and how long.
---

Storybook Astro supports the current major of Astro and the one before it, and the current major of Storybook and the one before it. A version that falls out of that window is dropped in a new major release of Storybook Astro, never in a minor or a patch.

## What 2.x supports

| Tool | Supported |
| --- | --- |
| **Astro** | 6 and 7 |
| **Storybook** | 10 and 11 |
| **Vite** | 7 (Astro 6) and 8 (Astro 7) |
| **Node.js** | 22.19.0 and later, or 24 and later |

Storybook 10 support ends in Storybook Astro 3.0. Storybook Astro 2.x supports both Storybook majors for its whole life.

See [Version Compatibility](/how-it-works/version-compatibility/) for how the framework stays compatible across Astro versions.

## What 1.x supports

Storybook Astro 1.x is the line for Astro 5, Vite 6 and Node 20, which 2.0 dropped. 2.0.0 shipped on December 5, 2026:

- **Until March 5, 2027**, the `1.x` branch gets security fixes and critical fixes for Astro 5 users.
- **After that**, 1.x gets no more releases.

There's no final 1.x release that warns about what 2.0 removes. The [migration guide](/guides/migrating-to-2/) and the [changelog](/reference/changelog/) cover it.

Everything else goes to 2.x only. Install the latest 1.x release with `npm install -D @storybook-astro/framework@1`.

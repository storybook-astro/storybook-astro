# Astro Panel

The "Astro" tab in Storybook's addon panel (#162). It shows what the server produced for the current story: its HTML, islands, stylesheets and render time. User documentation: `apps/website/src/content/docs/guides/astro-panel.md`.

## Problem Statement

DevTools shows the DOM after scripts ran, and after the renderer moved a story's CSS into the iframe head. So it can't directly answer:

- What did Astro produce, before hydration changed it?
- Are the islands there, with the right `client:*` directive and props?
- Which stylesheets does the story ship, and in what order?
- Is the server slow, or something else?

## Data Flow

1. The server's response carries what only the server knows. Dev adds `serverMs` and, for a failed render, `error` to the render response. Server mode sends its time in a `Server-Timing: astro-render;dur=…` header, since its body is plain HTML. Each stylesheet has a `source`.
2. `renderAstroToCanvas` (`renderer/src/render.tsx`) writes the story, then `reportRender` (`renderer/src/reportRender.ts`) emits `storybook-astro/render-info` with an `AstroRenderInfo` (`renderer/src/types.ts`). `describeRender` (`renderer/src/renderInfo.ts`) builds its HTML, islands and styles from the response, and the order of linked stylesheets from the iframe head, where one the last story also linked keeps its place.
3. `framework/src/manager.tsx` registers the panel, which shows the last event for the current story.

| | Dev | Static build | Server build |
|---|---|---|---|
| HTML, islands, directives, props | Yes | Yes | Yes |
| Island's framework | From `renderer-url` | `client:only` only | `client:only` only |
| Stylesheet source | Source file | Built file, or "Inline" | Linked file, or "Inline" |
| Stylesheet size | Yes | Yes | Inline CSS only |
| Server time, round trip | Yes | No | Yes |

## Design Decisions

**Decision 1: It ships in the framework, on by default.** `preset.ts` exports `managerEntries`, which Storybook's manager builder collects from framework presets as it does from addons.

**Decision 2: The tab only shows on Astro stories.** `disabled` returns true when `parameters.renderer` is anything but `'astro'`, which the renderer sets on every story. Storybook itself applies `parameters.astroPanel.disable` through the panel's `paramKey`.

**Decision 3: One event per render that reached the canvas, in story view only.** A render that a newer one replaced, or whose story Storybook removed, sends nothing. A Docs page would send every story's HTML to a panel it doesn't show.

**Decision 4: The panel renders only while it's visible, and starts from the last event.** Storybook keeps every panel mounted and passes each one `active: true`, also behind another tab, so highlighting a story's HTML there would slow down every edit. An `IntersectionObserver` tells when the panel can be seen, which also covers a closed addon area and a tab shown by default. When it appears, the panel subscribes and then reads `channel.last(event)`, so it doesn't miss a render. It ignores an event for another story.

**Decision 5: Islands are read from the response, not the canvas,** which hydration changes. Props are decoded from Astro's `[type, value]` format to JSON in the preview and sent as text, so Storybook's channel doesn't cut deep objects short.

**Decision 6: The server's time leaves out its queue.** Renders run one at a time, so counting the wait would blame the wrong story. It does include setting up the story's rules. The round trip includes it. Static builds send no times: a build machine's would be misread.

**Decision 7: Astro's own additions are left out of the HTML.** The inline `astro-island` and directive scripts are several KB on every story with an island and bury its markup, as `data-astro-source-*` attributes do in dev.

**Decision 8: A failed render replaces the last one.** The panel shows the error, so it never presents an old render as current. Dev's render response carries its error. For anything thrown before the render reaches the canvas (a loader, `beforeEach`, a decorator, the request), `reportStoryFailures` follows Storybook's own error events, since Storybook doesn't call the renderer when a loader throws. An error after the render, as in a play function, leaves the render in the panel.

**Decision 9: HTML over 50,000 characters isn't highlighted.** Storybook's `SyntaxHighlighter` takes about 0.35 s for 50 KB and over 12 s for 200 KB. As plain text, 1 MB takes about 0.5 s.

## Storybook Versions

`manager.tsx` compiles its JSX to `React.createElement` (the `@jsxRuntime classic` comment). Storybook gives manager code its own React, but Storybook 10 doesn't include `react/jsx-runtime`. It also only uses components that both Storybook 10 and 11 provide.

## Known Limitations

- An island inside a slot its parent didn't render isn't listed. Astro keeps it in a `<template>`, and it doesn't hydrate unless the parent shows the slot.
- On Cloudflare Workers the clock stops while code runs, so a render without I/O measures zero and its server time is left out.
- `ISLAND_SCRIPT` in `renderInfo.ts` recognizes Astro's scripts by their code. If Astro rewrites them, they show in the HTML again.

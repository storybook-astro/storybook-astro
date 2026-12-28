---
title: Astro Panel
description: See the HTML, islands, styles and render time behind an Astro story.
---

The **Astro** tab, next to Controls and Actions, shows what the server produced for the story on the canvas. Use it when a story looks wrong: your browser's dev tools show the page after scripts ran and the preview moved the CSS, and this shows what Astro sent. There's nothing to set up.

It only has details for Astro stories. On a [framework component story](/writing-stories/framework-components/) that sets `parameters.renderer`, or a story that returns plain HTML, it says so instead.

## What it shows

The first line says where the story was rendered and how long it took:

- **Rendered in** is the server's own work. In dev, a component's first render takes longer because Vite compiles it.
- **Round trip** also includes the network and any wait for other stories, which render one at a time.

A static build shows no times, since its stories were rendered at build time. A server build on Cloudflare Workers can leave out the server's time, because Workers stop the clock while code runs.

**Islands** lists each framework component the story hydrates, with its `client:*` directive and its props. An interactive component that isn't listed has no `client:*` directive, so Astro renders it without its JavaScript. In a build, the framework is only shown for `client:only` islands.

**Styles** lists the story's stylesheets in the order they apply, so a later one wins at equal specificity. In dev, each is named by its source file, relative to your project. Builds name the built file, or show "Inline" for CSS that Astro put in the page. Styles from `.storybook/preview.js` aren't listed.

**HTML** is the server's markup, with a button to copy it. It leaves out what Astro adds for itself: its island scripts and, in dev, the `data-astro-source-*` attributes.

If a render fails, the tab shows its error instead.

## Hiding it

Set `parameters.astroPanel.disable` on a story, a component or, as here, the whole project:

```js
// .storybook/preview.js
export const parameters = {
  astroPanel: { disable: true },
};
```

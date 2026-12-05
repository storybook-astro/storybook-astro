/**
 * Registers `printAstroHole` as the renderer's `PrintHole`, so Storybook 11
 * can fill an Astro story's snippet template with the args a control changed
 * (issue #444). Importing it is all it takes.
 *
 * The framework's `experimental_storyDocsProvider` names this module as its
 * `printHole`, and Storybook imports it on the server and in the manager. The
 * preview imports it from `entry-preview-docs.ts` (CSF3) and the framework's
 * `definePreview` (CSF factories), for Show code and the `Source` block.
 *
 * Storybook's `registerPrintHole` (`storybook/internal/docs-tools/snippets`)
 * stores the printer on `globalThis` under this symbol. That entry doesn't
 * exist on Storybook 10, which this module also loads on, so the printer is
 * stored under the same symbol here instead of importing it. Storybook 10
 * never reads it.
 *
 * Storybook's slot holds one printer for the whole preview, and the last
 * module to set it wins. On Storybook 11, `@storybook/react`, `@storybook/vue3`
 * and `@storybook/svelte` register theirs from their `entry-preview-docs`,
 * `preview` and package index modules, and `storybook-solidjs-vite` from its
 * `renderer` and `renderer/docs` entries. The framework loads only their
 * `entry-preview` (Solid's `renderer/solid1`), which registers none, but a
 * stories file that imports from one of those packages would replace the
 * Astro printer. Every template in an Astro Storybook is the Astro provider's
 * (it drops the templates of the stories files it passes on), so the slot
 * keeps the Astro printer and ignores a later registration.
 */
import { printAstroHole } from './generateAstroSource.ts';

const PRINT_HOLE = Symbol.for('storybook/docs-tools/print-hole');

Object.defineProperty(globalThis, PRINT_HOLE, {
  configurable: true,
  get: () => printAstroHole,
  set: () => {}
});

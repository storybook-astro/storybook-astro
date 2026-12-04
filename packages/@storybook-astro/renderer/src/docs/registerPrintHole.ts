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
 * stored the same way here instead of importing it. Storybook 10 never reads
 * it.
 */
import { printAstroHole } from './generateAstroSource.ts';

const PRINT_HOLE = Symbol.for('storybook/docs-tools/print-hole');

(globalThis as Record<symbol, unknown>)[PRINT_HOLE] = printAstroHole;

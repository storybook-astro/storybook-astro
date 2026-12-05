/**
 * storybook-solidjs-vite's Solid 1 preview annotations, from whichever entry
 * the installed release has: `renderer/solid1` on Storybook 11, and
 * `renderer/solid-legacy` on 10.6 and later 10.x releases, as the framework's
 * Solid integration picks them (`integrations/solid.ts`). Lets the Solid
 * portable-story tests run in the storybook-10 CI job too.
 *
 * The specifier is built at runtime, so Vite doesn't try to resolve the entry
 * the installed release lacks.
 */
const ENTRIES = ['solid1', 'solid-legacy'];

async function loadSolidPreviewAnnotations(): Promise<Record<string, unknown>> {
  let lastError: unknown;

  for (const entry of ENTRIES) {
    try {
      return await import(/* @vite-ignore */ `storybook-solidjs-vite/renderer/${entry}`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

export const solidPreviewAnnotations = await loadSolidPreviewAnnotations();

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/preset.ts',
    'src/types.ts',
    'src/render.tsx',
    'src/entry-preview.ts',
    'src/entry-preview-docs.ts',
    'src/extractArgTypes.ts',
    'src/preview-defaults.ts',
    'src/decorators.ts',
    'src/decoratedTree.ts',
    'src/storyStyles.ts',
    // The framework's `definePreview` starts it before it loads the renderer.
    'src/storyFailures.ts',
    'src/slotArgs.ts',
    // The framework's story docs provider builds AI agents' snippets with it.
    'src/docs/generateAstroSource.ts',
    // Storybook 11 imports it on the server and in the manager to fill
    // snippet templates (the story docs provider's `printHole`).
    'src/docs/registerPrintHole.ts',
    // The framework's `definePreview` adds it for CSF-factory previews.
    'src/docs/sourceDecorator.ts',
    'src/index.ts',
  ],
  format: ['esm'],
  dts: {
    // render.tsx and entry-preview.ts import virtual modules that cannot be
    // resolved during isolated DTS compilation. Both are runtime-only entries
    // loaded by Vite/Storybook — they have no public API consumers needing DTS.
    // extractArgTypes.ts, preview-defaults.ts, decorators.ts, decoratedTree.ts,
    // storyStyles.ts, storyFailures.ts, slotArgs.ts and docs/generateAstroSource.ts are
    // virtual-module-free, so the framework imports their types directly.
    entry: [
      'src/preset.ts',
      'src/types.ts',
      'src/extractArgTypes.ts',
      'src/preview-defaults.ts',
      'src/decorators.ts',
      'src/decoratedTree.ts',
      'src/storyStyles.ts',
      'src/storyFailures.ts',
      'src/slotArgs.ts',
      'src/docs/generateAstroSource.ts',
      'src/docs/sourceDecorator.ts',
      'src/index.ts',
    ],
  },
  sourcemap: true,
  clean: true,
  external: [
    'astro',
    'astro:scripts/page.js',
    'storybook',
    'storybook/internal/types',
    'react',
    'react-dom',
    '@storybook/react',
    /^virtual:/,
  ],
});

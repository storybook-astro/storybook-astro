import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/node/index.ts',
    'src/preset.ts',
    'src/testing.ts',
    'src/vitest/index.ts',
    'src/integrations/index.ts',
    // Its own entry because core's docgen worker imports it by absolute path.
    'src/docgen/docgen-worker.ts',
    'src/renderer/renderer-dev.ts',
    'src/renderer/renderer-static.ts',
    'src/renderer/renderer-server.ts',
    // `@storybook-astro/framework/server-app`, bundled into the generated render app.
    'src/serverApp/runtime.ts',
    'src/middleware.ts',
    // Storybook's manager builder bundles it (`managerEntries` in preset.ts).
    'src/manager.tsx',
    'src/vitest/global-setup.ts',
    // Its own entry because Astro loads it by path as `image.service.entrypoint`.
    'src/storybookImageService.ts',
  ],
  format: ['esm'],
  dts: {
    // middleware.ts is loaded dynamically via viteServer.ssrLoadModule at runtime
    // and imports virtual modules that can't be resolved during DTS compilation.
    // It has no public API consumers, so DTS is not needed for it.
    entry: [
      'src/index.ts',
      'src/node/index.ts',
      'src/preset.ts',
      'src/testing.ts',
      'src/vitest/index.ts',
      'src/integrations/index.ts',
      'src/docgen/docgen-worker.ts',
    ],
  },
  sourcemap: true,
  clean: true,
  external: [
    'astro',
    'storybook',
    'storybook/internal/types',
    // Optional peer, loaded through a guarded dynamic import so docgen degrades
    // to a no-op when a project has no TypeScript (docs/specs/docgen.md#failure-modes).
    'typescript',
    'vite',
    'react',
    'react-dom',
    'vue',
    'svelte',
    'solid-js',
    'preact',
    'alpinejs',
    '@storybook/react',
    '@storybook/vue3',
    '@storybook/svelte',
    '@storybook/preact',
    '@storybook-astro/renderer',
    'storybook-solidjs',
    'sanitize-html',
    'virtual:astro-container-renderers',
    // Provided by the render app's Astro build (serverApp/build.ts).
    /^virtual:storybook-astro\//,
  ],
});

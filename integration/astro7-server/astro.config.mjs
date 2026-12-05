// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import react from '@astrojs/react';
import solid from '@astrojs/solid-js';
import vue from '@astrojs/vue';
import preact from '@astrojs/preact';
import svelte from '@astrojs/svelte';
import alpinejs from '@astrojs/alpinejs';

export default defineConfig({
  // Every stylesheet as a file, so tests/subpath.spec.ts covers a linked
  // stylesheet's url() under a subpath (astro6-server keeps Astro's inlining).
  build: { inlineStylesheets: 'never' },
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'Inter',
      cssVariable: '--font-inter',
      weights: [400, 700]
    }
  ],
  integrations: [
    react({
      include: ['**/react/**']
    }),
    solid({
      include: ['**/solid/**']
    }),
    preact({
      include: ['**/preact/**']
    }),
    vue(),
    svelte(),
    alpinejs()
  ]
});

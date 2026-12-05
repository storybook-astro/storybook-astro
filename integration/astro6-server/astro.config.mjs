// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import react from '@astrojs/react';

export default defineConfig({
  integrations: [
    react({
      include: ['**/react/**']
    }),
    preact({
      include: ['**/preact/**']
    })
  ]
});

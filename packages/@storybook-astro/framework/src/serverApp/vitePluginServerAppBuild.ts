import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from 'storybook/internal/node-logger';
import type { Plugin } from 'vite';
import { buildServerApp } from './build.ts';

/**
 * Builds server mode's render app at the end of `storybook build`, so no
 * separate command is needed.
 *
 * Storybook writes `index.json` alongside the preview build rather than
 * strictly before it, so this waits until the whole file is there. Storybook
 * also copies its static dirs alongside the preview build, and the render app
 * copies the output when Astro finishes, a few seconds later; nothing tells a
 * plugin when that copy is done.
 */
export function vitePluginServerAppBuild(options: Parameters<typeof buildServerApp>[0]): Plugin {
  return {
    name: 'storybook-astro:server-app-build',
    apply: 'build',
    async closeBundle(error?: Error) {
      // Vite also calls this after a failed build.
      if (error) {
        return;
      }

      await waitForIndex(resolve(options.staticDir, 'index.json'));
      const startedAt = Date.now();

      await buildServerApp(options);
      logger.info(`[storybook-astro] Render app built in ${Date.now() - startedAt} ms`);
    }
  };
}

/** Waits until the story index exists and parses, so a half-written file isn't read. */
async function waitForIndex(file: string, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    try {
      JSON.parse(await readFile(file, 'utf-8'));

      return;
    } catch {
      if (Date.now() > deadline) {
        throw new Error(`[storybook-astro] ${file} was not written; can't build the render app.`);
      }

      await sleep(100);
    }
  }
}

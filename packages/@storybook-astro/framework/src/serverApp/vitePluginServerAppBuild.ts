import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from 'storybook/internal/node-logger';
import type { Plugin } from 'vite';
import { buildServerApp } from './build.ts';

/**
 * Builds server mode's render app at the end of `storybook build`, so no
 * separate command is needed.
 *
 * The render app copies Storybook's output as its public directory. Storybook
 * writes `index.json`, copies its static dirs and writes its manifests
 * alongside the preview build, not before it, and exits as soon as they're
 * done, so nothing runs after them. This waits until `index.json` parses and
 * the output stops changing. (`--stats-json` is written after the preview
 * build, so it stays in `storybook-static` only.)
 */
export function vitePluginServerAppBuild(options: Parameters<typeof buildServerApp>[0]): Plugin {
  // Vite also calls closeBundle after a failed build, and passes it no error
  // when the failure came while writing the output, so this waits for a
  // finished write instead.
  let previewWritten = false;

  return {
    name: 'storybook-astro:server-app-build',
    apply: 'build',
    buildStart() {
      previewWritten = false;
    },
    writeBundle() {
      previewWritten = true;
    },
    async closeBundle() {
      if (!previewWritten) {
        return;
      }

      await waitForIndex(resolve(options.staticDir, 'index.json'));
      await waitForOutputToSettle(options.staticDir);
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

/** Waits until no file in Storybook's output has been added or changed size for a second. */
async function waitForOutputToSettle(dir: string, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let previous = '';

  for (;;) {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const files = await Promise.all(
      entries
        .filter((entry) => entry.isFile())
        .map(async (entry) => {
          const file = resolve(entry.parentPath, entry.name);

          return `${file}:${(await stat(file).catch(() => undefined))?.size}`;
        })
    );
    const current = files.sort().join('\n');

    if (current === previous || Date.now() > deadline) {
      return;
    }

    previous = current;
    await sleep(1000);
  }
}

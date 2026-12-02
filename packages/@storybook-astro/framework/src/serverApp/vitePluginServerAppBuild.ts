import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from 'storybook/internal/node-logger';
import type { Plugin } from 'vite';
import { buildServerApp } from './build.ts';

/**
 * Builds the Astro app at the end of `storybook build`, so no separate
 * command is needed: server mode's render app, or static mode's prerender.
 *
 * Both need Storybook's `index.json`, and the render app also copies
 * Storybook's output as its public directory. Storybook
 * writes `index.json`, copies its static dirs and writes its manifests
 * alongside the preview build, not before it, and exits as soon as they're
 * done, so no hook runs after them. This waits until `index.json` parses and
 * the output stops changing, then builds; a write that comes later still
 * (manifest docgen on a large project, say) is copied in when the process
 * exits. (`--stats-json` is written after the preview build, so it stays in
 * `storybook-static` only.)
 */
export function vitePluginServerAppBuild<Options extends { staticDir: string }>(
  options: Options,
  /** Server mode's render app by default; static mode passes its prerender build. */
  buildApp: (options: Options) => Promise<{ clientDir?: string } | void> = buildServerApp as never
): Plugin {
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

      const { clientDir } = (await buildApp(options)) ?? {};

      logger.info(`[storybook-astro] Astro app built in ${Date.now() - startedAt} ms`);

      if (clientDir) {
        copyOutputAgainOnExit(options.staticDir, clientDir);
      }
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
        throw new Error(`[storybook-astro] ${file} was not written; can't build the Astro app.`);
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

/**
 * Copies Storybook's output into the render app once more when `storybook
 * build` exits, which it does as soon as all its writes are done. Only a
 * synchronous copy can run then.
 */
function copyOutputAgainOnExit(staticDir: string, clientDir: string) {
  process.once('exit', (code) => {
    if (code !== 0) {
      return;
    }

    try {
      copyTreeSync(staticDir, clientDir);
    } catch (error) {
      process.stderr.write(`[storybook-astro] Couldn't copy Storybook's output into the render app: ${String(error)}\n`);
      process.exitCode = 1;
    }
  });
}

/** `fs.cpSync`, which is still experimental on Node 20. */
function copyTreeSync(from: string, to: string) {
  mkdirSync(to, { recursive: true });

  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      copyTreeSync(join(from, entry.name), join(to, entry.name));
    } else {
      copyFileSync(join(from, entry.name), join(to, entry.name));
    }
  }
}

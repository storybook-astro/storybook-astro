import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resolveTestingIntegrationsForRoot } from '../testing/integration-config.ts';
import { defineConfig } from './config.ts';

// Astro's getViteConfig, reduced to recording the inline config it was given.
const getViteConfig = vi.fn((viteConfig: object, inlineAstroConfig: object) => async () => ({
  ...viteConfig,
  inlineAstroConfig
}));

vi.mock('../importAstroConfig.ts', () => ({
  importAstroConfig: async () => ({ getViteConfig })
}));

let workspaceDir: string;

beforeEach(async () => {
  workspaceDir = await mkdtemp(join(tmpdir(), 'storybook-astro-vitest-config-'));
  getViteConfig.mockClear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(workspaceDir, { recursive: true, force: true });
});

// An astro.config whose integrations are plain objects with the names the
// real ones report, so the test needs none of them installed.
async function writeAstroConfig(dir: string, names: string[], fileName = 'astro.config.mjs') {
  const integrations = names.map((name) => `{ name: '${name}', hooks: {} }`);

  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, fileName), `export default { integrations: [${integrations.join(', ')}] };`);
}

async function resolveConfig(options: Parameters<typeof defineConfig>[0]) {
  return defineConfig(options)({ mode: 'test', command: 'serve' });
}

describe('UI frameworks from astro.config in component tests', () => {
  test('render through the daemon without changing the Vitest config', async () => {
    await writeAstroConfig(workspaceDir, ['@astrojs/react', '@astrojs/solid-js']);

    await resolveConfig({ root: workspaceDir });

    expect(resolveTestingIntegrationsForRoot(workspaceDir).map((integration) => integration.name)).toEqual([
      'react',
      'solid'
    ]);
    // Solid's Vite plugin would switch the tests to jsdom.
    expect(getViteConfig.mock.calls[0][1]).toMatchObject({ integrations: [] });
  });

  test('astroConfigFile is read from the working directory, as Astro reads it', async () => {
    const appDir = join(workspaceDir, 'apps', 'site');

    await writeAstroConfig(appDir, ['@astrojs/react'], 'astro.config.test.mjs');
    vi.spyOn(process, 'cwd').mockReturnValue(workspaceDir);

    await resolveConfig({ root: appDir, astroConfigFile: 'apps/site/astro.config.test.mjs' });

    expect(resolveTestingIntegrationsForRoot(appDir).map((integration) => integration.name)).toEqual(['react']);
    expect(getViteConfig.mock.calls[0][1]).toMatchObject({ configFile: 'apps/site/astro.config.test.mjs' });
  });
});

describe('a project with Astro actions (issue #437)', () => {
  test('gets an adapter for its component tests, since Astro requires one', async () => {
    await resolveConfig({ root: workspaceDir });

    expect(getViteConfig.mock.calls[0][1]).toHaveProperty('adapter');
  });

  test("keeps its own adapter when the tests read the project's astro.config", async () => {
    await writeFile(
      join(workspaceDir, 'astro.config.mjs'),
      "export default { adapter: { name: '@astrojs/node', hooks: {} } };"
    );
    vi.spyOn(process, 'cwd').mockReturnValue(workspaceDir);

    await resolveConfig({ root: workspaceDir, astroConfigFile: 'astro.config.mjs' });

    expect(getViteConfig.mock.calls[0][1]).not.toHaveProperty('adapter');
  });

  test('gets an adapter when the astro.config its tests read has none', async () => {
    await writeAstroConfig(workspaceDir, [], 'astro.config.test.mjs');
    vi.spyOn(process, 'cwd').mockReturnValue(workspaceDir);

    await resolveConfig({ root: workspaceDir, astroConfigFile: 'astro.config.test.mjs' });

    expect(getViteConfig.mock.calls[0][1]).toHaveProperty('adapter');
  });
});

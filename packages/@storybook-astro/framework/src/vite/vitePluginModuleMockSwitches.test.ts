import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { refuseActionsMiddlewareSource } from '../serverApp/files.ts';
import { collectModuleMocks, createSwitchModuleSource, vitePluginModuleMockSwitches, packageName } from './vitePluginModuleMockSwitches.ts';

describe('createSwitchModuleSource', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'storybook-astro-switch-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * Writes a real module and its switch module, and loads the switch as the
   * render app would. The registry records the switch so the test can flip it.
   */
  async function loadSwitch(realSource: string, exportNames: string[]) {
    await writeFile(join(dir, 'shared.mjs'), 'export const shared = "real shared";');
    await writeFile(join(dir, 'real.mjs'), realSource);
    await writeFile(
      join(dir, 'registry.mjs'),
      'export const switches = new Map(); export function registerModuleMockSwitch(specifier, apply) { switches.set(specifier, apply); }'
    );
    await writeFile(
      join(dir, 'switch.mjs'),
      createSwitchModuleSource({
        specifier: './api.ts',
        realModuleId: join(dir, 'real.mjs'),
        registryModule: join(dir, 'registry.mjs'),
        exportNames
      })
    );

    const switchModule = await import(/* @vite-ignore */ join(dir, 'switch.mjs'));
    // The same specifier the switch module imports, so both get one registry.
    const { switches } = await import(/* @vite-ignore */ join(dir, 'registry.mjs'));

    return { switchModule, apply: switches.get('./api.ts') };
  }

  test('exports named like its own variables, and the default export, switch to the mock and back', async () => {
    const { switchModule, apply } = await loadSwitch(
      'export const real = "real"; export const replacements = "real"; export default "real";',
      ['real', 'replacements', 'default']
    );

    apply({ exports: { real: 'mock', replacements: 'mock', default: 'mock' }, replacement: '' });
    expect([switchModule.real, switchModule.replacements, switchModule.default]).toEqual(['mock', 'mock', 'mock']);

    apply(undefined);
    expect([switchModule.real, switchModule.replacements, switchModule.default]).toEqual(['real', 'real', 'real']);
  });

  test("an export * module loads, and mocking a name it re-exports fails instead of being ignored", async () => {
    const { switchModule, apply } = await loadSwitch(
      'export * from "./shared.mjs"; export const own = "real own";',
      ['own', '*']
    );

    expect(switchModule.shared).toBe('real shared');

    apply({ exports: { own: 'mock own' }, replacement: '' });
    expect(switchModule.own).toBe('mock own');

    expect(() => apply({ exports: { shared: 'mock shared' }, replacement: '' })).toThrow(
      "Can't mock shared of ./api.ts in a server build: it's re-exported with export *"
    );
  });

  test('as in dev, an export the mock leaves out is undefined, not the real one', async () => {
    const { switchModule, apply } = await loadSwitch(
      'export const fetchUser = () => "real user"; export const fetchStars = () => 66;',
      ['fetchUser', 'fetchStars']
    );

    apply({ exports: { fetchUser: () => 'mock user' }, replacement: '' });
    expect(switchModule.fetchUser()).toBe('mock user');
    expect(switchModule.fetchStars).toBeUndefined();

    apply(undefined);
    expect(switchModule.fetchStars()).toBe(66);
  });

  test("server mode still refuses action requests, and only those, while a story mocks Astro's actions module", async () => {
    const { apply } = await loadSwitch(
      `export const actions = {};
export const getActionContext = ({ url }) => ({ action: url.includes('_action') ? {} : undefined });`,
      ['actions', 'getActionContext']
    );

    await writeFile(
      join(dir, 'middleware.mjs'),
      refuseActionsMiddlewareSource().replace("'astro:actions'", JSON.stringify(join(dir, 'switch.mjs')))
    );

    const { onRequest } = await import(/* @vite-ignore */ join(dir, 'middleware.mjs'));
    const next = () => new Response('rendered');
    const request = async (url: string) => (await onRequest({ url }, next)).status;

    // One mock leaves `getActionContext` out, the other says no request calls an action.
    for (const exports of [{ actions: {} }, { actions: {}, getActionContext: () => ({}) }]) {
      apply({ exports, replacement: '' });

      expect(await request('/storybook-astro/render/0')).toBe(200);
      expect(await request('/?_action=like')).toBe(403);
    }
  });
});

test('packageName finds the package a mocked bare specifier comes from', () => {
  expect(packageName('@octokit/rest/dist/index.js')).toBe('@octokit/rest');
  expect(packageName('lodash/get')).toBe('lodash');
  expect(packageName('./githubClient.ts')).toBeUndefined();
  expect(packageName('/abs/api.ts')).toBeUndefined();
  expect(packageName('node:fs')).toBeUndefined();
  expect(packageName('fs')).toBeUndefined();
});

describe('vitePluginModuleMockSwitches', () => {
  test("a mocked module imported by an island stays the real one in the browser build", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-switch-'));
    const rulesFile = join(dir, 'story-rules.ts');

    await writeFile(rulesFile, "mock('./api.ts', () => ({}));");

    const plugin = vitePluginModuleMockSwitches({ rulesConfigFilePath: rulesFile, registryModule: 'registry' });
    const resolveId = plugin.resolveId as unknown as (this: unknown, id: string, importer: string) => Promise<unknown>;
    const resolve = vi.fn(async () => ({ id: join(dir, 'api.ts'), external: false }));

    const inBrowser = await resolveId.call({ environment: { config: { consumer: 'client' } }, resolve }, './api.ts', join(dir, 'Island.tsx'));
    const onServer = await resolveId.call({ environment: { config: { consumer: 'server' } }, resolve }, './api.ts', join(dir, 'Card.astro'));

    expect(inBrowser).toBeNull();
    expect(onServer).toMatch(/^\0storybook-astro-mock-switch:/);

    // A Node builtin is external, but the switch module can still import it.
    const builtin = await resolveId.call(
      { environment: { config: { consumer: 'server' } }, resolve: async () => ({ id: 'node:os', external: true }) },
      './api.ts',
      join(dir, 'Card.astro')
    );

    expect(builtin).toMatch(/^\0storybook-astro-mock-switch:/);

    await rm(dir, { recursive: true, force: true });
  });
});

test("a rule that renames the mock helper fails the build instead of skipping its mocks", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(rulesFile, "export default { rules: [{ match: '*', use: ({ story, mock: stub }) => stub('./api.ts', () => ({})) }] };");

  expect(() => collectModuleMocks(rulesFile)).toThrow("don't rename it");

  await rm(dir, { recursive: true, force: true });
});

test("a mock key outside a rule's use parameters, or a function named mock, is fine", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(
    rulesFile,
    [
      "function mock(spec) { return spec; }",
      "const fixture = ({ parameters: { mock: 'github' } });",
      "export default { rules: [{ match: '*', use: ({ mock }) => mock('./api.ts', () => ({})) }] };"
    ].join('\n')
  );

  expect([...collectModuleMocks(rulesFile).keys()]).toEqual(['./api.ts']);

  await rm(dir, { recursive: true, force: true });
});

test("mock() calls in a project module the rules file imports are found, and commented-out ones aren't", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(
    join(dir, 'mocks.ts'),
    [
      '// Each helper calls mock(specifier, …) for its own client.',
      "export const mockGithub = (mock) => mock('./github.ts', './github.mock.ts');",
      "/* mock('./old.ts', () => ({})) */"
    ].join('\n')
  );
  await writeFile(
    rulesFile,
    [
      "import { mockGithub } from './mocks.js';",
      "const docs = 'https://example.com/mocking';",
      "// mock('./retired.ts', () => ({}));",
      "export default { rules: [{ match: '*', use: ({ mock }) => { mockGithub(mock); mock('./api.ts', () => ({})); } }] };"
    ].join('\n')
  );

  expect(Object.fromEntries(collectModuleMocks(rulesFile))).toEqual({
    './api.ts': [],
    './github.ts': ['./github.mock.ts']
  });

  await rm(dir, { recursive: true, force: true });
});

test('a template literal with a placeholder fails the build like any other non-literal module', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(
    rulesFile,
    "export default { rules: [{ match: '*', use: ({ mock, story }) => mock(`./api/${story.name}.ts`, () => ({})) }] };"
  );

  expect(() => collectModuleMocks(rulesFile)).toThrow('as a string literal');

  await rm(dir, { recursive: true, force: true });
});

test("a mock method of another object, a declared mock method or signature, and a regex literal don't fail the build", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(
    rulesFile,
    [
      "interface Helpers { mock(specifier: string): void }",
      'const fixtures = { mock(name) { return name; } };',
      "const quoteOrSlash = /['\"]\\/\\//;",
      'tools.mock(fixtureName);',
      "export default { rules: [{ match: '*', use: async ({ mock }) => { await mock('./api.ts', () => ({})); } }] };"
    ].join('\n')
  );

  expect([...collectModuleMocks(rulesFile).keys()]).toEqual(['./api.ts']);

  await rm(dir, { recursive: true, force: true });
});

test('a mock() call awaited or returned with a variable still fails the build', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storybook-astro-rules-'));
  const rulesFile = join(dir, 'story-rules.ts');

  await writeFile(
    rulesFile,
    "export default { rules: [{ match: '*', use: async ({ mock }) => { const path = './api.ts'; await mock(path, () => ({})); } }] };"
  );

  expect(() => collectModuleMocks(rulesFile)).toThrow('as a string literal');

  await rm(dir, { recursive: true, force: true });
});

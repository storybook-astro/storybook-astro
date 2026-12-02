import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createSwitchModuleSource, packageName } from './moduleMockSwitchesPlugin.ts';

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
});

test('packageName finds the package a mocked bare specifier comes from', () => {
  expect(packageName('@octokit/rest/dist/index.js')).toBe('@octokit/rest');
  expect(packageName('lodash/get')).toBe('lodash');
  expect(packageName('./githubClient.ts')).toBeUndefined();
  expect(packageName('/abs/api.ts')).toBeUndefined();
  expect(packageName('node:fs')).toBeUndefined();
  expect(packageName('fs')).toBeUndefined();
});

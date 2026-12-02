import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { projectFrameworkRuntimePackages } from './frameworkRuntimePackages.ts';

test('only the framework runtimes the project can resolve are deduped', async () => {
  const projectDir = await mkdtemp(join(tmpdir(), 'storybook-astro-dedupe-'));

  try {
    await writeFile(join(projectDir, 'package.json'), '{}');
    await mkdir(join(projectDir, 'node_modules', 'preact'), { recursive: true });
    await writeFile(join(projectDir, 'node_modules', 'preact', 'package.json'), '{"name":"preact"}');

    expect(projectFrameworkRuntimePackages(projectDir)).toEqual(['preact']);
  } finally {
    await rm(projectDir, { recursive: true, force: true });
  }
});

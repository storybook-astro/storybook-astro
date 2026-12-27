import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { stylesheetSource } from './stylesheetSource.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), 'storybook-astro-source-')));
  await mkdir(join(workspace, 'site'));
  await writeFile(join(workspace, 'site', 'Card.astro'), '');
  await writeFile(join(workspace, 'shared.css'), '');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const sourceOf = (moduleId: string) => stylesheetSource(moduleId, join(workspace, 'site'));

test("names a component's style block by its file in the project", () => {
  expect(sourceOf(`${workspace}/site/Card.astro?astro&type=style&index=0&lang.css`)).toBe('Card.astro');
});

test('names a stylesheet from elsewhere in a monorepo by its path from the project', () => {
  expect(sourceOf(`${workspace}/shared.css`)).toBe('../shared.css');
});

test("names a plugin's virtual stylesheet by its id", () => {
  expect(sourceOf('\0virtual:uno.css')).toBe('virtual:uno.css');
});

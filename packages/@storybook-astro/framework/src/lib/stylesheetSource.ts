import { existsSync, realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { normalizePath } from 'vite';

/**
 * Names a stylesheet module for the Astro panel: its file relative to the
 * project, or a plugin's virtual module by its id.
 */
export function stylesheetSource(moduleId: string, projectDir: string) {
  const file = moduleId.replace(/^\0/, '').replace(/\?.*$/, '');

  // Vite's ids are real paths, which the project's own can differ from.
  return existsSync(file) ? normalizePath(relative(realpathSync(projectDir), file)) : file;
}

import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Plugin } from 'vite';

const SWITCH_ID_PREFIX = '\0storybook-astro-mock-switch:';

/**
 * Story-rule mocks for server mode, whose built render app cannot reload modules per render.
 *
 * Every import of a specifier the rules file mocks is routed through a switch
 * module: it re-exports the real module as live `let` bindings, and the render
 * runtime points those bindings at the story's mock for the length of one
 * render (serverApp/moduleMockSwitches.ts). Specifiers match the import text,
 * exactly like the Vite runtime. A replacement-path mock's module is known from
 * the rules file, so the switch module imports it up front. A mocked package
 * is bundled rather than left external, so its imports can be routed too.
 */
export function moduleMockSwitchesPlugin(options: {
  rulesConfigFilePath?: string;
  /** The module that exports `registerModuleMockSwitch`, so the app holds one registry. */
  registryModule: string;
}): Plugin {
  const rulesConfigFilePath = options.rulesConfigFilePath;
  const moduleMocks = rulesConfigFilePath ? collectModuleMocks(rulesConfigFilePath) : new Map<string, string[]>();

  return {
    name: 'storybook-astro:module-mock-switches',
    enforce: 'pre',
    config() {
      const packages = [...moduleMocks.keys()].map(packageName).filter((name) => name !== undefined);

      return packages.length > 0 ? { ssr: { noExternal: packages } } : undefined;
    },
    async resolveId(id, importer) {
      if (!moduleMocks.has(id) || !importer || importer.startsWith(SWITCH_ID_PREFIX)) {
        return null;
      }

      // Mocks apply to server renders. An island that imports a mocked module
      // keeps the real one in the browser, without the render runtime.
      if (this.environment?.config.consumer === 'client') {
        return null;
      }

      const realModule = await this.resolve(id, importer, { skipSelf: true });

      if (!realModule) {
        return null;
      }

      // A Node builtin is always external, and always there at runtime, so the
      // switch module imports it as it is.
      if (realModule.external && !isBuiltin(realModule.id)) {
        this.error(
          `[storybook-astro] Can't mock ${id} in a server build: the build leaves it external, so the story would call the real module.`
        );
      }

      return `${SWITCH_ID_PREFIX}${JSON.stringify([id, realModule.id])}`;
    },
    async load(id) {
      if (!id.startsWith(SWITCH_ID_PREFIX)) {
        return null;
      }

      const [specifier, realModuleId] = JSON.parse(id.slice(SWITCH_ID_PREFIX.length)) as [
        string,
        string
      ];
      const exportNames = isBuiltin(realModuleId)
        ? Object.keys(await import(realModuleId))
        : ((await this.load({ id: realModuleId })).exports ?? []);
      const replacements: Record<string, string> = {};

      for (const replacement of moduleMocks.get(specifier) ?? []) {
        const resolved = await this.resolve(replacement, rulesConfigFilePath);

        if (!resolved) {
          throw new Error(`${rulesConfigFilePath}: cannot resolve the mock replacement ${replacement}`);
        }

        replacements[replacementKey(replacement, rulesConfigFilePath!)] = resolved.id;
      }

      return createSwitchModuleSource({
        specifier,
        realModuleId,
        replacements,
        registryModule: options.registryModule,
        exportNames
      });
    }
  };
}

/**
 * Reads the string literals passed to `mock(...)` in the rules file: each
 * mocked specifier, with the replacement paths it is mocked with.
 */
export function collectModuleMocks(rulesConfigFilePath: string): Map<string, string[]> {
  const source = readFileSync(rulesConfigFilePath, 'utf-8');
  const moduleMocks = new Map<string, string[]>();

  for (const match of source.matchAll(/\bmock\(\s*(['"`])([^'"`]+)\1(?:\s*,\s*(['"`])([^'"`]+)\3)?/g)) {
    const [, , specifier, , replacement] = match;
    const replacements = moduleMocks.get(specifier) ?? [];

    if (replacement && !replacements.includes(replacement)) {
      replacements.push(replacement);
    }

    moduleMocks.set(specifier, replacements);
  }

  // The build only finds calls named `mock(`, so a renamed helper's mocks would be skipped silently.
  // Only in a rule's `use` parameters, so a `mock:` key elsewhere (a story
  // parameter, a fixture) is left alone.
  if (/\buse\s*(?::\s*(?:async\s*)?(?:function\s*)?)?\(\s*\{[^}]*\bmock\s*:/.test(source)) {
    throw new Error(
      `${rulesConfigFilePath}: server mode finds mocks by the name mock, so don't rename it in a rule's parameters ({ mock: stub }).`
    );
  }

  // A function of the file's own named mock is declared, not called.
  if (/(?<!function\s+)\bmock\(\s*[^'"`\s)]/.test(source)) {
    throw new Error(
      `${rulesConfigFilePath}: server mode needs the module passed to mock() as a string literal, e.g. mock('./api.ts', ...).`
    );
  }

  return moduleMocks;
}

/** The package a bare specifier imports from (`@scope/pkg/sub` → `@scope/pkg`), or undefined for a path or a Node builtin. */
export function packageName(specifier: string) {
  if (/^[./]|^[a-zA-Z]:|^\0|^virtual:/.test(specifier) || isBuiltin(specifier)) {
    return undefined;
  }

  const parts = specifier.split('/');

  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/** The replacement as `rules.ts` records it at render time: relative paths resolve against the rules file. */
function replacementKey(replacement: string, rulesConfigFilePath: string) {
  if (isAbsolute(replacement)) {
    return replacement.replace(/\\/g, '/');
  }

  if (replacement.startsWith('.')) {
    return resolve(dirname(rulesConfigFilePath), replacement).replace(/\\/g, '/');
  }

  return replacement;
}

export function createSwitchModuleSource(options: {
  specifier: string;
  realModuleId: string;
  /** Module ids of the replacement-path mocks, keyed as the render runtime names them. */
  replacements?: Record<string, string>;
  registryModule: string;
  /** The real module's exports as Rollup lists them; `*` stands for an `export * from`. */
  exportNames: string[];
}) {
  const replacements = Object.entries(options.replacements ?? {});
  const specifier = JSON.stringify(options.specifier);
  // Names an `export * from` re-exports aren't known here, so they pass
  // through unswitched; a mock of one fails the render instead of being ignored.
  const reexportsAll = options.exportNames.includes('*');
  // Locals are numbered, and exported under their real names as strings, so
  // no export name can collide with the module's own variables or be invalid.
  const bindings = options.exportNames
    .filter((name) => name !== '*')
    .map((name, index) => ({ name: JSON.stringify(name), local: `__storybookAstroExport${index}` }));

  return [
    `import * as __storybookAstroReal from ${JSON.stringify(options.realModuleId)};`,
    ...replacements.map(
      ([, moduleId], index) => `import * as __storybookAstroReplacement${index} from ${JSON.stringify(moduleId)};`
    ),
    `import { registerModuleMockSwitch as __storybookAstroRegister } from ${JSON.stringify(options.registryModule)};`,
    `const __storybookAstroReplacements = { ${replacements
      .map(([key], index) => `${JSON.stringify(key)}: __storybookAstroReplacement${index}`)
      .join(', ')} };`,
    ...(reexportsAll
      ? [`const __storybookAstroSwitched = new Set([${bindings.map(({ name }) => name).join(', ')}]);`]
      : []),
    ...bindings.map(({ name, local }) => `let ${local} = __storybookAstroReal[${name}];`),
    `export { ${bindings.map(({ name, local }) => `${local} as ${name}`).join(', ')} };`,
    ...(reexportsAll ? [`export * from ${JSON.stringify(options.realModuleId)};`] : []),
    `__storybookAstroRegister(${specifier}, (mock) => {`,
    '  const source = mock ? mock.exports ?? __storybookAstroReplacements[mock.replacement] : __storybookAstroReal;',
    '  if (!source) {',
    `    throw new Error(\`[storybook-astro] \${mock.replacement} replaces \${${specifier}} but isn't in this build: pass it to mock() as a string literal.\`);`,
    '  }',
    ...(reexportsAll
      ? [
          '  for (const name of Object.keys(source)) {',
          '    if (mock && !__storybookAstroSwitched.has(name) && name in __storybookAstroReal) {',
          `      throw new Error(\`[storybook-astro] Can't mock \${name} of \${${specifier}} in a server build: it's re-exported with export *. Mock the module that declares it.\`);`,
          '    }',
          '  }'
        ]
      : []),
    ...bindings.map(
      ({ name, local }) =>
        `  ${local} = ${name} in source ? source[${name}] : __storybookAstroReal[${name}];`
    ),
    '});'
  ].join('\n');
}

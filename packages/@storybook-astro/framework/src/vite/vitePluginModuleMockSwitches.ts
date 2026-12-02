import { existsSync, readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';

const SWITCH_ID_PREFIX = '\0storybook-astro-mock-switch:';
const SWITCHED_SPECIFIERS_ID = 'virtual:storybook-astro/mock-switches';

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
export function vitePluginModuleMockSwitches(options: {
  rulesConfigFilePath?: string;
  /** The module that exports `registerModuleMockSwitch`, so the app holds one registry. */
  registryModule: string;
}): Plugin {
  const rulesConfigFilePath = options.rulesConfigFilePath;
  const moduleMocks = rulesConfigFilePath ? collectModuleMocks(rulesConfigFilePath) : new Map<string, string[]>();

  const plugin: Plugin = {
    name: 'storybook-astro:module-mock-switches',
    enforce: 'pre',
    // Several of Astro's own plugins are `enforce: 'pre'` too, and come first,
    // so its `astro:content` resolver would answer before this one and a mock
    // of it would be skipped (#194). Moving to the front before Vite builds
    // each environment's plugins puts the switches ahead of them, as
    // storySsrVite.ts does for static builds.
    configResolved(config) {
      const plugins = config.plugins as Plugin[];
      const index = plugins.indexOf(plugin);

      if (index > 0) {
        plugins.splice(index, 1);
        plugins.unshift(plugin);
      }
    },
    config() {
      const packages = [...moduleMocks.keys()].map(packageName).filter((name) => name !== undefined);

      return packages.length > 0 ? { ssr: { noExternal: packages } } : undefined;
    },
    async resolveId(id, importer) {
      if (id === SWITCHED_SPECIFIERS_ID) {
        return `\0${SWITCHED_SPECIFIERS_ID}`;
      }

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
      // What the render runtime checks a story's mocks against.
      if (id === `\0${SWITCHED_SPECIFIERS_ID}`) {
        return `export const switchedSpecifiers = ${JSON.stringify([...moduleMocks.keys()])};`;
      }

      if (!id.startsWith(SWITCH_ID_PREFIX)) {
        return null;
      }

      const [specifier, realModuleId] = JSON.parse(id.slice(SWITCH_ID_PREFIX.length)) as [
        string,
        string
      ];
      const bundlerExportNames = isBuiltin(realModuleId)
        ? Object.keys(await import(realModuleId))
        : ((await this.load({ id: realModuleId })).exports ?? []);
      // Rollup lists only its `__require` helper for a CommonJS module.
      const exportNames = bundlerExportNames.some((name) => name !== 'default' && !name.startsWith('__'))
        ? bundlerExportNames
        : [...new Set([...bundlerExportNames, ...(await commonJsExportNames(realModuleId))])];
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
        // A virtual module's id (`\0astro:content`) can't be imported by
        // name, so the switch imports its specifier; resolveId leaves a switch
        // module's own imports to the plugin that owns them.
        realModuleId: realModuleId.startsWith('\0') ? specifier : realModuleId,
        replacements,
        registryModule: options.registryModule,
        exportNames
      });
    }
  };

  return plugin;
}

/**
 * The names Node finds on a package's CommonJS module. Rollup (Vite 7) lists
 * no named exports for one, so a switch would leave `import { valid } from
 * 'semver'` without its export; Rolldown (Vite 8) lists them itself.
 */
async function commonJsExportNames(moduleId: string) {
  if (!moduleId.includes('/node_modules/') || !/\.c?js$/.test(moduleId)) {
    return [];
  }

  try {
    const names = Object.keys(await import(pathToFileURL(moduleId).href));

    return names.filter((name) => name !== 'module.exports' && name !== '__esModule');
  } catch {
    return [];
  }
}

/**
 * Reads the string literals passed to `mock(...)` in the rules file and the
 * project modules it imports: each mocked specifier, with the replacement
 * paths it is mocked with.
 */
export function collectModuleMocks(rulesConfigFilePath: string): Map<string, string[]> {
  const moduleMocks = new Map<string, string[]>();
  const visited = new Set<string>();
  const pending = [rulesConfigFilePath];

  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (visited.has(file)) {
      continue;
    }

    visited.add(file);

    const source = withoutComments(readFileSync(file, 'utf-8'));

    for (const match of source.matchAll(/(?<!\.\s*)\bmock\(\s*(['"`])([^'"`]+)\1(?:\s*,\s*(['"`])([^'"`]+)\3)?/g)) {
      const [, , specifier, , replacement] = match;

      // A template literal with a placeholder isn't known until the rule runs.
      if (specifier.includes('${') || replacement?.includes('${')) {
        throw new Error(
          `${file}: server mode needs the module passed to mock() as a string literal, e.g. mock('./api.ts', ...).`
        );
      }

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
        `${file}: server mode finds mocks by the name mock, so don't rename it in a rule's parameters ({ mock: stub }).`
      );
    }

    if (callsMockWithoutLiteral(source)) {
      throw new Error(
        `${file}: server mode needs the module passed to mock() as a string literal, e.g. mock('./api.ts', ...).`
      );
    }

    // A rule can call mock() from a helper module of the project's own.
    for (const [, specifier] of source.matchAll(/\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"`](\.{1,2}\/[^'"`]+)['"`]/g)) {
      const helper = resolveHelperModule(resolve(dirname(file), specifier));

      if (helper) {
        pending.push(helper);
      }
    }
  }

  return moduleMocks;
}

/** A relative import as Node or Vite finds it on disk, with or without its extension. */
function resolveHelperModule(path: string) {
  const extensions = ['', '.ts', '.mts', '.js', '.mjs', '.tsx', '.jsx'];
  const candidates = [
    ...extensions.map((extension) => `${path}${extension}`),
    // TypeScript lets `./helpers.js` name `./helpers.ts`.
    ...['.ts', '.mts', '.tsx'].map((extension) => path.replace(/\.[cm]?js$/, extension)),
    ...extensions.slice(1).map((extension) => resolve(path, `index${extension}`))
  ];

  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/**
 * Whether the source calls `mock()` with something other than a string
 * literal. A method of another object (`vi.mock(x)`), and a function or method
 * named mock being declared (`function mock(spec) {`, `mock(name) {`, a
 * TypeScript signature `mock(specifier: string): void`), are not calls.
 */
function callsMockWithoutLiteral(source: string) {
  for (const match of source.matchAll(/(?<!\.\s*)(\bfunction\s+)?\bmock\(/g)) {
    if (match[1]) {
      continue;
    }

    const argsStart = match.index + match[0].length;
    let depth = 1;
    let argsEnd = argsStart;

    while (argsEnd < source.length && depth > 0) {
      depth += source[argsEnd] === '(' ? 1 : source[argsEnd] === ')' ? -1 : 0;
      argsEnd++;
    }

    const args = source.slice(argsStart, argsEnd - 1).trim();
    const after = source.slice(argsEnd);
    const isDeclaration = /^\s*(?::[^;{=]*)?\{/.test(after) || /^[\w$]+\s*\??\s*:/.test(args);

    if (args !== '' && !isDeclaration && !/^['"`]/.test(args)) {
      return true;
    }
  }

  return false;
}

/**
 * The source with its comments and regular expression literals blanked out,
 * so a commented-out `mock()` call is neither collected nor rejected. Strings
 * are skipped, so a URL's `//` stays.
 */
function withoutComments(source: string) {
  let result = '';
  let quote: string | undefined;

  for (let index = 0; index < source.length; index++) {
    const char = source[index];

    if (quote) {
      result += char;

      if (char === '\\') {
        result += source[++index] ?? '';
      } else if (char === quote) {
        quote = undefined;
      }
    } else if (char === '/' && source[index + 1] === '/') {
      const end = source.indexOf('\n', index);

      index = end === -1 ? source.length : end - 1;
    } else if (char === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2);
      const comment = source.slice(index, end === -1 ? source.length : end + 2);

      result += comment.replace(/[^\n]/g, ' ');
      index += comment.length - 1;
    } else if (char === '/' && /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof)\s*$/.test(result)) {
      // A regular expression literal, which can hold quotes and slashes.
      let end = index + 1;
      let inClass = false;

      for (; end < source.length && source[end] !== '\n'; end++) {
        if (source[end] === '\\') {
          end++;
        } else if (source[end] === '[') {
          inClass = true;
        } else if (source[end] === ']') {
          inClass = false;
        } else if (source[end] === '/' && !inClass) {
          break;
        }
      }

      result += `/${' '.repeat(Math.max(end - index - 1, 0))}/`;
      index = end;
    } else {
      if (char === "'" || char === '"' || char === '`') {
        quote = char;
      }

      result += char;
    }
  }

  return result;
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
    // As in dev, a mock replaces the whole module: an export it leaves out is undefined.
    ...bindings.map(({ name, local }) => `  ${local} = source[${name}];`),
    '});'
  ].join('\n');
}

import { fileURLToPath } from 'node:url';
import type { IndexEntry, Options, StoryDocsPayload } from 'storybook/internal/types';
import { afterEach, describe, expect, test, vi } from 'vitest';
/* eslint-disable camelcase -- the preset keys Storybook core reads. */
import {
  experimental_docgenProvider,
  experimental_manifests,
  experimental_storyDocsProvider,
  features as applyFeatures,
  isDocgenProviderEnabled,
  managerEntries,
  usesAddonDocs,
  viteFinal
} from './preset.ts';
/* eslint-enable camelcase */
import type { FrameworkOptions } from './types.ts';
import type * as StoryDocsPayloadModule from './docgen/story-docs-payload.ts';

interface Scenario {
  configDir?: string;
  features?: Record<string, unknown>;
  /** The `docs` preset; addon-docs makes it non-empty. */
  docs?: Record<string, unknown>;
  frameworkOptions?: Partial<FrameworkOptions>;
  build?: Options['build'];
  configType?: Options['configType'];
}

/** The slice of Storybook's preset `Options` the docgen provider reads. */
function storybookOptions({
  configDir = '/project/.storybook',
  features,
  docs,
  frameworkOptions,
  build,
  configType = 'DEVELOPMENT'
}: Scenario = {}): Options {
  return {
    configDir,
    configType,
    build,
    presets: {
      apply: async (key: string) => {
        if (key === 'features') {
          return features ?? {};
        }

        if (key === 'docs') {
          return docs ?? {};
        }

        return frameworkOptions ?? {};
      }
    }
  } as unknown as Options;
}

// The Storybook version the preset sees. Storybook 11 renamed the flag, so the
// version decides which name turns the Docgen Server on.
const installed = vi.hoisted(() => ({ storybook: '10.6.0' }));

// What Storybook 11's docgen helpers report. They aren't in Storybook 10, so
// they're only exported while the version above is 11 or newer.
const storybook11 = vi.hoisted(() => ({
  typescriptReady: true,
  /** The error core reports when `typescriptReady` is false; a missing package by default. */
  typescriptError: undefined as Error | undefined,
  typescriptChecks: 0,
  typescriptResolvedTo: undefined as string | undefined
}));

// The project's main config, as core's `loadMainConfig` returns it.
const mainConfig = vi.hoisted(() => ({ features: undefined as Record<string, unknown> | undefined }));

const typescriptMissing = vi.hoisted(
  () => 'Storybook could not find the `typescript` package to run docgen.'
);

const isStorybook11 = () => Number.parseInt(installed.storybook, 10) >= 11;

vi.mock('storybook/internal/common', async (importOriginal) => {
  const actual = await importOriginal<{ versions: Record<string, string> }>();

  return {
    ...actual,
    versions: {
      ...actual.versions,
      get storybook() {
        return installed.storybook;
      }
    },
    // Core's check without a warning, which the framework uses.
    get getTypeScriptForDocgenError() {
      return isStorybook11()
        ? (resolve: (specifier: string) => string) => {
            storybook11.typescriptChecks += 1;
            storybook11.typescriptResolvedTo = resolve('typescript/package.json');

            return storybook11.typescriptReady
              ? undefined
              : (storybook11.typescriptError ?? new Error(typescriptMissing));
          }
        : undefined;
    },
    loadMainConfig: async () => ({ features: mainConfig.features }),
    // Core's check that warns, as `@storybook/react` calls it. The framework
    // doesn't, since its extractor warns too (issue #367).
    get isTypeScriptReadyForDocgen() {
      return isStorybook11()
        ? async (resolve: (specifier: string) => string) => {
            storybook11.typescriptChecks += 1;
            storybook11.typescriptResolvedTo = resolve('typescript/package.json');

            if (!storybook11.typescriptReady) {
              console.warn(typescriptMissing);
            }

            return storybook11.typescriptReady;
          }
        : undefined;
    }
  };
});

// Lets a test make the story docs builder throw, as an unexpected stories
// file shape could, or document a stories file without reading it from disk.
const storyDocsBuilder = vi.hoisted(() => ({
  error: undefined as Error | undefined,
  loadError: undefined as Error | undefined,
  payload: undefined as StoryDocsPayload | undefined,
  /** Payloads by stories file, for a request that lists several. */
  payloadByImportPath: {} as Record<string, StoryDocsPayload>,
  /** The context the provider last called the builder with. */
  context: undefined as StoryDocsPayloadModule.StoryDocsPayloadContext | undefined
}));

vi.mock('./docgen/story-docs-payload.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof StoryDocsPayloadModule>();

  return {
    ...actual,
    // A getter, so reading the export fails as a module that can't link would.
    get buildStoryDocsPayload() {
      if (storyDocsBuilder.loadError) {
        throw storyDocsBuilder.loadError;
      }

      return (...args: Parameters<typeof actual.buildStoryDocsPayload>) => {
        storyDocsBuilder.context = args[1];

        if (storyDocsBuilder.error) {
          throw storyDocsBuilder.error;
        }

        if (storyDocsBuilder.payload) {
          return Promise.resolve(storyDocsBuilder.payload);
        }

        const importPath = (args[0].entry as { importPath?: string }).importPath;

        if (importPath && storyDocsBuilder.payloadByImportPath[importPath]) {
          return Promise.resolve(storyDocsBuilder.payloadByImportPath[importPath]);
        }

        return actual.buildStoryDocsPayload(...args);
      };
    }
  };
});

const flagOn = { experimentalDocgenServer: true };

const withAddonDocs = { defaultName: 'Docs' };

afterEach(() => {
  vi.restoreAllMocks();
  installed.storybook = '10.6.0';
  storybook11.typescriptReady = true;
  storybook11.typescriptError = undefined;
  storybook11.typescriptChecks = 0;
  mainConfig.features = undefined;
  storybook11.typescriptResolvedTo = undefined;
  storyDocsBuilder.error = undefined;
  storyDocsBuilder.payload = undefined;
  storyDocsBuilder.payloadByImportPath = {};
  storyDocsBuilder.loadError = undefined;
  storyDocsBuilder.context = undefined;
});

describe('contributing the Docgen Server descriptor', () => {
  test('points core at the worker entry, rooted at the project', async () => {
    const [descriptor] = await experimental_docgenProvider([], storybookOptions({ features: flagOn }));

    expect(descriptor.moduleSpecifier).toMatch(/docgen[/\\]docgen-worker\.js$/);
    // Absolute, because core imports it across a worker boundary.
    expect(descriptor.moduleSpecifier.startsWith('/')).toBe(true);
    expect(descriptor.options).toEqual({
      projectRoot: '/project',
      tsconfigPath: undefined,
      prerendered: false
    });
  });

  test('appends to what other presets already registered', async () => {
    const earlier = { moduleSpecifier: '/somewhere/other-worker.js' };
    const descriptors = await experimental_docgenProvider(
      [earlier],
      storybookOptions({ features: flagOn })
    );

    expect(descriptors).toHaveLength(2);
    expect(descriptors[0]).toBe(earlier);
  });

  test('honors resolveFrom and a custom tsconfig', async () => {
    const [descriptor] = await experimental_docgenProvider(
      [],
      storybookOptions({
        features: flagOn,
        frameworkOptions: { resolveFrom: '/apps/site', docgen: { tsconfigPath: '/apps/site/tsconfig.json' } }
      })
    );

    expect(descriptor.options).toEqual({
      projectRoot: '/apps/site',
      tsconfigPath: '/apps/site/tsconfig.json',
      prerendered: false
    });
  });

  test('tells the worker a static build is pre-rendered (issue #375)', async () => {
    const [descriptor] = await experimental_docgenProvider(
      [],
      storybookOptions({ features: flagOn, configType: 'PRODUCTION' })
    );

    expect(descriptor.options).toMatchObject({ prerendered: true });
  });

  test('an explicit static render mode is pre-rendered too', async () => {
    const [descriptor] = await experimental_docgenProvider(
      [],
      storybookOptions({
        features: flagOn,
        configType: 'PRODUCTION',
        frameworkOptions: { renderMode: 'static' }
      })
    );

    expect(descriptor.options).toMatchObject({ prerendered: true });
  });

  test('a server-mode build still renders on request, so it is not pre-rendered', async () => {
    const [descriptor] = await experimental_docgenProvider(
      [],
      storybookOptions({
        features: flagOn,
        configType: 'PRODUCTION',
        frameworkOptions: { renderMode: 'server' }
      })
    );

    expect(descriptor.options).toMatchObject({ prerendered: false });
  });
});

describe('when the Docgen Server should not run', () => {
  test('the feature flag is off', async () => {
    expect(await experimental_docgenProvider([], storybookOptions())).toEqual([]);
  });

  test('the user turned docgen off entirely', async () => {
    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ features: flagOn, frameworkOptions: { docgen: false } })
    );

    expect(descriptors).toEqual([]);
  });

  test('Storybook is building for tests', async () => {
    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ features: flagOn, build: { test: { disableDocgen: true } } })
    );

    expect(descriptors).toEqual([]);
  });
});

describe('a prop filter cannot cross the worker boundary', () => {
  test('is reported, and extraction still moves to the worker', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ features: flagOn, frameworkOptions: { docgen: { propFilter: () => true } } })
    );

    expect(descriptors).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('propFilter'));
  });
});

test('a server build without an Astro adapter fails with a clear message', async () => {
  const options = storybookOptions({ configType: 'PRODUCTION', frameworkOptions: { renderMode: 'server' } });

  await expect(viteFinal!({}, options)).rejects.toThrow('Server builds need an Astro adapter');
});

describe('the flag name follows the installed Storybook', () => {
  test('Storybook 11 reads features.docgenServer', async () => {
    installed.storybook = '11.0.0-alpha.8';

    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ features: { docgenServer: true } })
    );

    expect(descriptors).toHaveLength(1);
  });

  test('Storybook 11 ignores the old experimentalDocgenServer name, and says so', async () => {
    installed.storybook = '11.0.0';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const descriptors = await experimental_docgenProvider([], storybookOptions({ features: flagOn }));

    // Core no longer starts the service for the old name, so the builder
    // path has to keep extracting or every props table would be empty.
    expect(descriptors).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('reads `features.docgenServer`'));
  });

  test('Storybook 10 ignores the new docgenServer name, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ features: { docgenServer: true } })
    );

    expect(descriptors).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('reads `features.experimentalDocgenServer`')
    );
  });
});

describe('declaring the docgen engine for the components manifest (issue #183)', () => {
  test('names the Astro engine when the Docgen Server is on', async () => {
    const manifests = await experimental_manifests({}, storybookOptions({ features: flagOn }));

    expect(manifests.components).toEqual({
      v: 0,
      components: {},
      meta: { docgen: 'astro-docgen', durationMs: 0 }
    });
  });

  test('keeps manifests other presets contributed', async () => {
    const docs = { v: 0, docs: {} };
    const manifests = await experimental_manifests({ docs }, storybookOptions({ features: flagOn }));

    expect(manifests.docs).toBe(docs);
  });

  test('leaves the manifests alone when the Docgen Server is off', async () => {
    const existing = { docs: { v: 0, docs: {} } };

    expect(await experimental_manifests(existing, storybookOptions())).toBe(existing);
  });
});

describe('the Docgen Server is on by default on Storybook 11 (issue #214)', () => {
  test('when the project has TypeScript with the compiler API', async () => {
    installed.storybook = '11.0.0';

    expect(await isDocgenProviderEnabled(false, storybookOptions())).toBe(true);
    // Looked up from the framework, which declares the `typescript` peer.
    expect(storybook11.typescriptResolvedTo).toMatch(/[/\\]typescript[/\\]package\.json$/);
  });

  test('but not without a usable TypeScript, so the Docgen Server stays off', async () => {
    installed.storybook = '11.0.0';
    storybook11.typescriptReady = false;

    expect(await isDocgenProviderEnabled(false, storybookOptions({ docs: withAddonDocs }))).toBe(
      false
    );
  });

  test('and with addon-docs says nothing about the missing TypeScript, which the extractor reports once (issue #367)', async () => {
    installed.storybook = '11.0.0';
    storybook11.typescriptReady = false;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await isDocgenProviderEnabled(false, storybookOptions({ docs: withAddonDocs }));

    expect(storybook11.typescriptChecks).toBe(1);
    expect(warn).not.toHaveBeenCalled();
  });

  test('and without addon-docs, where the extractor never runs, reports the missing TypeScript itself, once', async () => {
    installed.storybook = '11.0.0';
    storybook11.typescriptReady = false;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // A fresh preset module, so no earlier test has used up the one warning.
    vi.resetModules();
    const preset = await import('./preset.ts');

    // Core applies `features`, and so this hook, more than ten times at startup.
    for (let run = 0; run < 12; run += 1) {
      expect(await preset.isDocgenProviderEnabled(false, storybookOptions())).toBe(false);
    }

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[storybook-astro] TypeScript is not installed, so component descriptions and props tables are skipped. Install TypeScript 5 or 6 to get them.'
    );
  });

  test('and without addon-docs names a TypeScript 7, which is installed but has no compiler API', async () => {
    installed.storybook = '11.0.0';
    storybook11.typescriptReady = false;
    storybook11.typescriptError = Object.assign(new Error('no compiler API'), {
      name: 'SB_CORE-COMMON_0034 (TypeScriptWithoutCompilerApiError)',
      data: { version: '7.0.0' }
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.resetModules();
    const preset = await import('./preset.ts');

    expect(await preset.isDocgenProviderEnabled(false, storybookOptions())).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[storybook-astro] TypeScript 7.0.0 does not include the compiler API that documentation extraction uses, so component descriptions and props tables are skipped. To get them, install TypeScript 6 as `typescript`, keeping TypeScript 7.0.0 under an alias if you use it: https://storybook.js.org/docs/configure/integration/typescript#typescript-7'
    );
  });

  test.each([
    ['false, so nothing extracts', false],
    ['true, so the worker\'s extractor reports it', true]
  ])(
    'and without addon-docs leaves the warning out when the main config sets docgenServer to %s',
    async (_, docgenServer) => {
      installed.storybook = '11.0.0';
      storybook11.typescriptReady = false;
      mainConfig.features = { docgenServer };
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.resetModules();
      const preset = await import('./preset.ts');

      expect(await preset.isDocgenProviderEnabled(false, storybookOptions())).toBe(false);
      expect(warn).not.toHaveBeenCalled();
    }
  );

  test('but not when the project sets a prop filter, which the worker cannot run', async () => {
    installed.storybook = '11.0.0';

    const enabled = await isDocgenProviderEnabled(
      false,
      storybookOptions({ frameworkOptions: { docgen: { propFilter: () => true } } })
    );

    expect(enabled).toBe(false);
  });

  test('but not when the project turned docgen off', async () => {
    installed.storybook = '11.0.0';

    const enabled = await isDocgenProviderEnabled(
      false,
      storybookOptions({ frameworkOptions: { docgen: false } })
    );

    expect(enabled).toBe(false);
  });

  test('but not in a test build, which skips docgen, so TypeScript is never checked', async () => {
    installed.storybook = '11.0.0';

    const enabled = await isDocgenProviderEnabled(
      false,
      storybookOptions({ build: { test: { disableDocgen: true } } })
    );

    expect(enabled).toBe(false);
    expect(storybook11.typescriptChecks).toBe(0);
  });

  test('and stays off on a Storybook without the TypeScript check', async () => {
    expect(await isDocgenProviderEnabled(false, storybookOptions())).toBe(false);
  });
});

describe('the default and an explicit docgenServer agree on where docgen runs (issue #367)', () => {
  test.each([
    ['a test build', { build: { test: { disableDocgen: true } } }],
    ['docgen turned off', { frameworkOptions: { docgen: false as const } }]
  ])('%s gets no Docgen Server by default, and none when the flag is set', async (_, scenario) => {
    installed.storybook = '11.0.0';

    expect(await isDocgenProviderEnabled(false, storybookOptions(scenario))).toBe(false);

    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ ...scenario, features: { docgenServer: true } })
    );

    expect(descriptors).toEqual([]);
  });

  test('a prop filter keeps the builder path by default, and is reported when the flag forces the worker', async () => {
    installed.storybook = '11.0.0';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const scenario = { frameworkOptions: { docgen: { propFilter: () => true } } };

    expect(await isDocgenProviderEnabled(false, storybookOptions(scenario))).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    const descriptors = await experimental_docgenProvider(
      [],
      storybookOptions({ ...scenario, features: { docgenServer: true } })
    );

    expect(descriptors).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('propFilter'));
  });
});

describe('the components manifest is on by default on Storybook 11 (issue #214)', () => {
  test('is turned on, keeping the other features', async () => {
    installed.storybook = '11.0.0';

    const resolved = await applyFeatures({ docgenServer: true, controls: true });

    expect(resolved).toEqual({ docgenServer: true, controls: true, componentsManifest: true });
  });

  test('is left alone on Storybook 10', async () => {
    const existing = { experimentalDocgenServer: true, componentsManifest: false };

    expect(await applyFeatures(existing)).toBe(existing);
  });
});

/** The provider's extract function, in either of the shapes Storybook chains. */
// eslint-disable-next-line camelcase -- the preset key Storybook core reads.
function extractOf(provider: Awaited<ReturnType<typeof experimental_storyDocsProvider>>) {
  return typeof provider === 'function' ? provider : provider.extract;
}

describe('providing story docs for AI agents (issue #354)', () => {
  const reactEntry = {
    type: 'story',
    subtype: 'story',
    id: 'react-widget--default',
    name: 'Default',
    title: 'React/Widget',
    importPath: './src/Widget.stories.jsx'
  } as IndexEntry;

  test('passes a stories file it does not document to the next provider', async () => {
    const theirs: StoryDocsPayload = {
      id: 'react-widget',
      name: 'Widget',
      path: './src/Widget.stories.jsx',
      stories: {}
    };
    const next = vi.fn(async () => theirs);
    const provider = await experimental_storyDocsProvider(next);

    expect(typeof provider).toBe('function');
    expect(await extractOf(provider)({ entry: reactEntry })).toBe(theirs);
    expect(next).toHaveBeenCalledWith({ entry: reactEntry });
  });

  test('asks for no snippet templates, which Storybook 10 has no printer for', async () => {
    storyDocsBuilder.payload = { id: 'components-card', name: 'Card', path: './src/Card.stories.jsx', stories: {} };

    const provider = await experimental_storyDocsProvider(vi.fn(async () => undefined));

    await extractOf(provider)({ entry: reactEntry });

    expect(storyDocsBuilder.context).toEqual({ templates: false });
  });

  test('passes the request on to the next provider when building the story docs throws', async () => {
    storyDocsBuilder.error = new Error('Unexpected stories file');

    const theirs: StoryDocsPayload = {
      id: 'react-widget',
      name: 'Widget',
      path: './src/Widget.stories.jsx',
      stories: {}
    };
    const next = vi.fn(async () => theirs);
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)({ entry: reactEntry })).toBe(theirs);
  });

  test('passes the request on to the next provider when the story docs module fails to load', async () => {
    storyDocsBuilder.loadError = new SyntaxError("The requested module does not provide an export named 'loadCsf'");

    const theirs: StoryDocsPayload = {
      id: 'react-widget',
      name: 'Widget',
      path: './src/Widget.stories.jsx',
      stories: {}
    };
    const next = vi.fn(async () => theirs);
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)({ entry: reactEntry })).toBe(theirs);
  });
});

describe('story docs on Storybook 11, where providers are objects (issue #420)', () => {
  const reactEntry = {
    type: 'story',
    subtype: 'story',
    id: 'react-widget--default',
    name: 'Default',
    title: 'React/Widget',
    importPath: './src/Widget.stories.jsx'
  } as IndexEntry;

  const theirs: StoryDocsPayload = {
    id: 'react-widget',
    name: 'Widget',
    path: './src/Widget.stories.jsx',
    stories: {}
  };

  test('hands back an object whose printHole is the Astro printer, over the next provider\'s (issue #444)', async () => {
    const next = { extract: vi.fn(async () => theirs), printHole: '/react/print-hole.js' };
    const provider = await experimental_storyDocsProvider(next);

    expect(typeof provider).toBe('object');
    expect((provider as { printHole?: string }).printHole).toBe(
      fileURLToPath(import.meta.resolve('@storybook-astro/renderer/register-print-hole'))
    );
  });

  test('asks for snippet templates, which Storybook 11 fills as Controls change (issue #444)', async () => {
    storyDocsBuilder.payload = { id: 'components-card', name: 'Card', path: './src/Card.stories.jsx', stories: {} };

    const provider = await experimental_storyDocsProvider({ extract: vi.fn(async () => theirs) });

    await extractOf(provider)({ entry: reactEntry });

    expect(storyDocsBuilder.context).toEqual({ templates: true });
  });

  test('an Astro story never keeps the next provider\'s template (issue #444)', async () => {
    const ours: StoryDocsPayload = {
      id: 'components-card',
      name: 'Card',
      path: './src/Card.stories.jsx',
      stories: {
        'components-card--default': { id: 'components-card--default', name: 'Default', snippet: '<Card />' }
      }
    };
    const reactTemplate = ['<Card', { kind: 'attrs', spread: true, except: [], text: '' }, ' />'];

    storyDocsBuilder.payload = ours;

    const next = {
      extract: vi.fn(async () => ({
        ...theirs,
        stories: {
          'components-card--default': {
            id: 'components-card--default',
            name: 'Default',
            snippet: '<Card />',
            template: reactTemplate
          }
        }
      }))
    };
    const provider = await experimental_storyDocsProvider(next);
    const payload = await extractOf(provider)({ entry: reactEntry });

    expect(payload?.stories['components-card--default']).not.toHaveProperty('template');
  });

  test('a stories file passed on keeps its snippets but not the templates the Astro printer cannot fill (issue #444)', async () => {
    const reactStory = {
      id: 'react-widget--default',
      name: 'Default',
      snippet: 'const Default = () => <Widget />;',
      template: ['const Default = () => <Widget', { kind: 'attrs', spread: true, except: [], text: '' }, ' />;']
    };
    const next = { extract: vi.fn(async () => ({ ...theirs, stories: { [reactStory.id]: reactStory } })) };
    const provider = await experimental_storyDocsProvider(next);
    const payload = await extractOf(provider)({ entry: reactEntry });

    expect(payload?.stories[reactStory.id]).toEqual({
      id: reactStory.id,
      name: 'Default',
      snippet: 'const Default = () => <Widget />;'
    });
  });

  test('passes a stories file it does not document to the next provider\'s extract', async () => {
    const next = { extract: vi.fn(async () => theirs) };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)({ entry: reactEntry })).toBe(theirs);
    expect(next.extract).toHaveBeenCalledWith({ entry: reactEntry });
  });

  test('documents an Astro stories file over the next provider, without its import', async () => {
    const ours: StoryDocsPayload = {
      id: 'components-card',
      name: 'Card',
      path: './src/Card.stories.jsx',
      stories: {
        'components-card--default': { id: 'components-card--default', name: 'Default', snippet: '<Card title="Hello" />' }
      }
    };

    storyDocsBuilder.payload = ours;

    const next = {
      extract: vi.fn(async () => ({ ...theirs, import: "import { Card } from './Card';" }))
    };
    const provider = await experimental_storyDocsProvider(next);
    const astroEntry = { ...reactEntry, id: 'components-card--default', importPath: './src/Card.stories.jsx' } as IndexEntry;

    expect(await extractOf(provider)({ entry: astroEntry })).toEqual({ ...ours, import: undefined });
  });

  test('passes the request on when building the story docs throws', async () => {
    storyDocsBuilder.error = new Error('Unexpected stories file');

    const next = { extract: vi.fn(async () => theirs) };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)({ entry: reactEntry })).toBe(theirs);
  });
});

describe('story docs on Storybook 11.0.8, where extract takes a list (issue #460)', () => {
  const entryFor = (name: string) =>
    ({
      type: 'story',
      subtype: 'story',
      id: `components-${name.toLowerCase()}--default`,
      name: 'Default',
      title: `Components/${name}`,
      importPath: `./src/${name}.stories.jsx`
    }) as IndexEntry;

  const cardEntry = entryFor('Card');
  const widgetEntry = entryFor('Widget');

  const ours: StoryDocsPayload = {
    id: 'components-card',
    name: 'Card',
    path: './src/Card.stories.jsx',
    stories: {
      'components-card--default': { id: 'components-card--default', name: 'Default', snippet: '<Card />' }
    }
  };

  const widget: StoryDocsPayload = {
    id: 'components-widget',
    name: 'Widget',
    path: './src/Widget.stories.jsx',
    stories: {
      'components-widget--default': {
        id: 'components-widget--default',
        name: 'Default',
        snippet: 'const Default = () => <Widget />;',
        template: ['const Default = () => <Widget', { kind: 'attrs', spread: true, except: [], text: '' }, ' />;']
      }
    }
  } as StoryDocsPayload;

  test('settles one result per stories file, in order, asking the next provider for the whole list in one call', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const next = {
      extract: vi.fn(async (inputs: readonly { entry: IndexEntry }[]) =>
        inputs.map((input) => ({
          status: 'fulfilled' as const,
          value: input.entry === widgetEntry ? widget : { ...ours, stories: {}, import: "import { Card } from './Card';" }
        }))
      )
    };
    const provider = await experimental_storyDocsProvider(next);
    const inputs = [{ entry: widgetEntry }, { entry: cardEntry }];

    expect(await extractOf(provider)(inputs)).toEqual([
      {
        status: 'fulfilled',
        value: {
          ...widget,
          stories: {
            'components-widget--default': {
              id: 'components-widget--default',
              name: 'Default',
              snippet: 'const Default = () => <Widget />;'
            }
          }
        }
      },
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
    expect(next.extract).toHaveBeenCalledTimes(1);
    expect(next.extract).toHaveBeenCalledWith(inputs);
  });

  test('a stories file the next provider failed on stays failed, and the others still resolve', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const failure = new Error('Widget could not be read');
    const next = {
      extract: vi.fn(async () => [
        { status: 'rejected' as const, reason: failure },
        { status: 'fulfilled' as const, value: undefined }
      ])
    };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: widgetEntry }, { entry: cardEntry }])).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test('an Astro stories file keeps its snippet when the next provider fails on it', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const next = {
      extract: vi.fn(async () => [{ status: 'rejected' as const, reason: new Error('Card could not be read') }])
    };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: cardEntry }])).toEqual([
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test('when the next provider fails on the whole list, each file fails alone and Astro stories files keep their snippets', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const failure = new Error('The barrel file could not be read');
    const next = { extract: vi.fn(async () => Promise.reject(failure)) };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: widgetEntry }, { entry: cardEntry }])).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test('when the next provider throws before returning a promise, each file fails alone and Astro stories files keep their snippets', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const failure = new Error('The barrel file could not be read');
    const next = {
      extract: vi.fn(() => {
        throw failure;
      })
    };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: widgetEntry }, { entry: cardEntry }])).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test('a next provider that returns its results without a promise still has them merged', async () => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const next = { extract: vi.fn(() => [{ status: 'fulfilled' as const, value: undefined }]) };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: cardEntry }])).toEqual([
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test.each([
    ['nothing', undefined],
    ['a single payload, as on the single-file contract', { stories: {} }],
    ['fewer results than stories files', [{ status: 'fulfilled' as const, value: undefined }]],
    ['a list with an empty entry', [undefined, { status: 'fulfilled' as const, value: undefined }]],
    ['a list of payloads instead of settled results', [{ stories: {} }, { stories: {} }]]
  ])('when the next provider returns %s, each file fails alone and Astro stories files keep their snippets', async (_, returned) => {
    storyDocsBuilder.payloadByImportPath = { './src/Card.stories.jsx': ours };

    const next = { extract: vi.fn(async () => returned) };
    const provider = await experimental_storyDocsProvider(next);
    const results = await extractOf(provider)([{ entry: widgetEntry }, { entry: cardEntry }]);

    expect(results).toEqual([
      { status: 'rejected', reason: expect.any(Error) },
      { status: 'fulfilled', value: { ...ours, import: undefined } }
    ]);
  });

  test('a stories file the builder throws on passes on to the next provider\'s result', async () => {
    storyDocsBuilder.error = new Error('Unexpected stories file');

    const next = { extract: vi.fn(async () => [{ status: 'fulfilled' as const, value: undefined }]) };
    const provider = await experimental_storyDocsProvider(next);

    expect(await extractOf(provider)([{ entry: cardEntry }])).toEqual([{ status: 'fulfilled', value: undefined }]);
  });
});

describe('the Vite plugins viteFinal adds (#378)', () => {
  async function storybookAstroPluginNames(configType: Options['configType']) {
    const config = await viteFinal!(
      {},
      storybookOptions({
        configType,
        // This package has astro installed, which viteFinal loads.
        frameworkOptions: { integrations: [], fonts: [], resolveFrom: fileURLToPath(new URL('..', import.meta.url)) }
      })
    );
    const plugins = await Promise.all((config.plugins ?? []).flat(Infinity as 1));

    return plugins
      .flat(Infinity as 1)
      .map((plugin) => (plugin && typeof plugin === 'object' && 'name' in plugin ? plugin.name : undefined))
      .filter((name) => name?.startsWith('storybook-astro:'));
  }

  test('the dev server gets the optimizer options and the React refresh-wrapper guard', async () => {
    const names = await storybookAstroPluginNames('DEVELOPMENT');

    expect(names).toContain('storybook-astro:optimize-deps');
    expect(names).toContain('storybook-astro:skip-native-react-refresh');
  });

  test('a static build gets the optimizer options only', async () => {
    const names = await storybookAstroPluginNames('PRODUCTION');

    expect(names).toContain('storybook-astro:optimize-deps');
    expect(names).not.toContain('storybook-astro:skip-native-react-refresh');
  });
}, 60_000);

describe('a framework configured without options (issue #370)', () => {
  // Core returns the framework's `options`: undefined for
  // `framework: { name: '@storybook-astro/framework' }`, null with no framework config.
  function withoutFrameworkOptions(
    frameworkOptions: undefined | null,
    scenario: Scenario = {}
  ): Options {
    const options = storybookOptions(scenario);

    return {
      ...options,
      presets: {
        apply: async (key: string) =>
          key === 'features' ? (scenario.features ?? {}) : frameworkOptions
      }
    } as unknown as Options;
  }

  describe.each([undefined, null])('when core returns %s', (frameworkOptions) => {
    test('viteFinal configures Vite', async () => {
      const config = await viteFinal!(
        {},
        withoutFrameworkOptions(frameworkOptions, {
          // resolveFrom falls back to the config dir's parent: this package, which
          // has astro installed and no astro.config to load fonts from.
          configDir: fileURLToPath(new URL('../.storybook', import.meta.url))
        })
      );

      expect(config.plugins?.length).toBeGreaterThan(0);
    }, 60_000);

    test('the Docgen Server descriptor is contributed', async () => {
      const descriptors = await experimental_docgenProvider(
        [],
        withoutFrameworkOptions(frameworkOptions, { features: flagOn })
      );

      expect(descriptors).toHaveLength(1);
      expect(descriptors[0].options).toMatchObject({ projectRoot: '/project' });
    });

    test('the Docgen Server is on by default on Storybook 11', async () => {
      installed.storybook = '11.0.0';

      expect(await isDocgenProviderEnabled(false, withoutFrameworkOptions(frameworkOptions))).toBe(
        true
      );
    });
  });
});

describe('usesAddonDocs', () => {
  const withPresets = (values: Record<string, unknown>) =>
    ({ presets: { apply: async (key: string, initial?: unknown) => values[key] ?? initial } }) as unknown as Options;

  test("a `docs` field in the main config doesn't count as the addon", async () => {
    const react = { react: '/node_modules/react', reactDom: '/node_modules/react-dom' };

    expect(await usesAddonDocs(withPresets({ docs: { defaultName: 'Docs' }, resolvedReact: react }))).toBe(false);
  });

  test('the addon counts when `disableAutoDocs` leaves the `docs` preset empty', async () => {
    expect(await usesAddonDocs(withPresets({ resolvedReact: { mdx: '/node_modules/@mdx-js/react' } }))).toBe(true);
  });
});

test("adds the Astro panel to the Storybook UI, keeping other addons' panels", () => {
  expect(managerEntries(['/addon/manager.js'])).toEqual([
    '/addon/manager.js',
    fileURLToPath(new URL('./manager.js', import.meta.url))
  ]);
});

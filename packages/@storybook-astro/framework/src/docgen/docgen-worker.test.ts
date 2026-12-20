import type { DocgenPayload, DocgenProviderInput, IndexEntry } from 'storybook/internal/types';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AstroDocgen } from './index.ts';
import { createDocgenProvider } from './docgen-worker.ts';

type WorkerExtract = (docgen: AstroDocgen, inputs: unknown) => Promise<unknown>;

const lazyMiddleware = vi.hoisted(() => ({ extract: undefined as WorkerExtract | undefined }));
const payloads = vi.hoisted(() => ({ byImportPath: {} as Record<string, DocgenPayload | Error> }));

vi.mock('storybook/internal/common', () => ({
  createLazyDocgenMiddleware: (options: { extract: WorkerExtract }) => {
    lazyMiddleware.extract = options.extract;

    return () => undefined;
  }
}));

vi.mock('./docgen-payload.ts', () => ({
  buildDocgenPayload: async (input: DocgenProviderInput) => {
    const payload = payloads.byImportPath[(input.entry as { importPath: string }).importPath];

    if (payload instanceof Error) {
      throw payload;
    }

    return payload;
  }
}));

afterEach(() => {
  lazyMiddleware.extract = undefined;
  payloads.byImportPath = {};
});

const inputFor = (name: string): DocgenProviderInput =>
  ({
    entry: {
      type: 'story',
      subtype: 'story',
      id: `components-${name.toLowerCase()}--default`,
      name: 'Default',
      title: `Components/${name}`,
      importPath: `./src/${name}.stories.jsx`
    } as IndexEntry
  }) as DocgenProviderInput;

const payloadFor = (name: string): DocgenPayload =>
  ({ id: `components-${name.toLowerCase()}`, name, path: `./src/${name}.stories.jsx`, jsDocTags: {} }) as DocgenPayload;

function extractOfProvider() {
  createDocgenProvider({ projectRoot: '/project' });

  return lazyMiddleware.extract!;
}

const docgen = {} as AstroDocgen;

describe('the Astro docgen provider on either Storybook 11 API (issue #460)', () => {
  test('before Storybook 11.0.8, extracts the one input it is given', async () => {
    payloads.byImportPath = { './src/Card.stories.jsx': payloadFor('Card') };

    expect(await extractOfProvider()(docgen, inputFor('Card'))).toEqual(payloadFor('Card'));
  });

  test('from Storybook 11.0.8, settles one result per input, in order', async () => {
    payloads.byImportPath = { './src/Card.stories.jsx': payloadFor('Card') };

    expect(await extractOfProvider()(docgen, [inputFor('Widget'), inputFor('Card')])).toEqual([
      { status: 'fulfilled', value: undefined },
      { status: 'fulfilled', value: payloadFor('Card') }
    ]);
  });

  test('a component that fails to extract fails alone', async () => {
    const failure = new Error('Unreadable component');

    payloads.byImportPath = { './src/Broken.stories.jsx': failure, './src/Card.stories.jsx': payloadFor('Card') };

    expect(await extractOfProvider()(docgen, [inputFor('Broken'), inputFor('Card')])).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'fulfilled', value: payloadFor('Card') }
    ]);
  });
});

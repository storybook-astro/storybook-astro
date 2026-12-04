import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('storybook/internal/preview-api', () => ({
  emitTransformCode: () => {},
  useEffect: () => {}
}));

/** The docs decorators a preview started with these features gets. */
async function docsDecoratorsWith(features: Record<string, unknown> | undefined) {
  vi.stubGlobal('FEATURES', features);
  vi.resetModules();
  const { decorators } = await import('./entry-preview-docs.ts');

  return decorators.map((decorator) => decorator.name);
}

describe('the Code panel snippet', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('is left to Storybook 11 when it fills snippet templates with changed args', async () => {
    expect(
      await docsDecoratorsWith({ docgenServer: true, experimentalLiveServerSnippets: true })
    ).toEqual([]);
  });

  test('comes from the source decorator on Storybook 11 with live snippets off', async () => {
    expect(
      await docsDecoratorsWith({ docgenServer: true, experimentalLiveServerSnippets: false })
    ).toEqual(['sourceDecorator']);
  });

  test('comes from the source decorator on Storybook 11 with the Docgen Server off', async () => {
    expect(
      await docsDecoratorsWith({ docgenServer: false, experimentalLiveServerSnippets: true })
    ).toEqual(['sourceDecorator']);
  });

  test('comes from the source decorator on Storybook 10.6 with its Docgen Server on', async () => {
    expect(await docsDecoratorsWith({ experimentalDocgenServer: true })).toEqual([
      'sourceDecorator'
    ]);
  });

  test('comes from the source decorator when the preview has no features', async () => {
    expect(await docsDecoratorsWith(undefined)).toEqual(['sourceDecorator']);
  });
});

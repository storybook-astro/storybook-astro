import { expect, test } from 'vitest';
import { vitePluginServerIslandsInPlace } from './vitePluginServerIslandsInPlace.ts';

const transform = (code: string, id: string) =>
  (vitePluginServerIslandsInPlace().transform as { handler: (code: string, id: string) => unknown }).handler(code, id);

test('a server:defer component renders in place, its other attributes kept', () => {
  expect(transform('<Later server:defer name="x"/><Soon\nserver:defer>', '/p/Page.astro')).toEqual({
    code: '<Later name="x"/><Soon>',
    map: null
  });
});

test('server:defer={true} goes too, and the words in text stay', () => {
  expect(transform('<Later server:defer={true} /><p>Use server:defer here</p>', '/p/Page.astro')).toEqual({
    code: '<Later /><p>Use server:defer here</p>',
    map: null
  });
});

test('leaves other files and look-alike attributes alone', () => {
  expect(transform('<Later server:defer/>', '/p/Page.astro?astro&type=style&index=0&lang.css')).toBeUndefined();
  expect(transform('<Later server:deferred/>', '/p/Page.astro')).toEqual({ code: '<Later server:deferred/>', map: null });
});

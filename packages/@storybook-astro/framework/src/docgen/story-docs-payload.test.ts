import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IndexEntry } from 'storybook/internal/types';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildStoryDocsPayload } from './story-docs-payload.ts';

// Inside the package, matching the existing .vitest-*-fixture-* convention.
const packageDir = fileURLToPath(new URL('../..', import.meta.url));
const workingDir = mkdtempSync(join(packageDir, '.vitest-story-docs-fixture-'));

const write = (name: string, lines: string[]) =>
  writeFileSync(join(workingDir, name), lines.join('\n'));

beforeAll(() => {
  write('Button.astro', ['---', 'const { variant } = Astro.props;', '---', '<button><slot /></button>']);

  write('Button.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    "const shared = { size: 'lg' };",
    '',
    'export default {',
    "  title: 'Astro/Button',",
    '  component: Button,',
    "  args: { variant: 'solid' }",
    '};',
    '',
    'export const Default = {',
    "  parameters: { docs: { description: { story: 'Default solid button.' } } },",
    "  args: { slots: { default: 'Click me' } }",
    '};',
    '',
    '/** Outline variant at large size. */',
    'export const Outline = {',
    "  args: { ...shared, variant: 'outline', items: [1, 2], slots: { default: 'Read the docs' } }",
    '};',
    '',
    'export const Labeled = {',
    "  name: 'With a label',",
    "  args: { 'slot-default': 'Labeled', onClick: () => {} }",
    '};'
  ]);

  write('ArgTypes.stories.jsx', [
    "import Button from './Button.astro';",
    "import { sharedArgTypes } from './argTypes.js';",
    '',
    'export default {',
    "  title: 'Astro/ArgTypes',",
    '  component: Button,',
    "  argTypes: { icon: { options: ['Check'], mapping: { Check: 'check-icon' } } }",
    '};',
    '',
    "export const Mapped = { args: { icon: 'Check', variant: 'solid' } };",
    '',
    'export const Conditional = {',
    "  argTypes: { label: { if: { arg: 'showLabel' } } },",
    "  args: { label: 'Hi', showLabel: true }",
    '};',
    '',
    "export const OnAGlobal = { argTypes: { label: { if: { global: 'theme' } } }, args: { label: 'Hi' } };",
    '',
    "export const Shared = { argTypes: sharedArgTypes, args: { label: 'Hi' } };",
    '',
    "export const SharedArgType = { argTypes: { label: sharedArgTypes.label }, args: { label: 'Hi' } };",
    '',
    'export const Repeated = {',
    "  argTypes: { label: {}, label: { if: { arg: 'showLabel' } } },",
    "  args: { label: 'Hi', showLabel: true }",
    '};'
  ]);

  write('Assigned.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    "export default { title: 'Astro/Assigned', component: Button };",
    '',
    'export const Mapped = {};',
    "Mapped.args = { icon: 'Check', variant: 'solid' };",
    "Mapped.argTypes = { icon: { options: ['Check'], mapping: { Check: 'check-icon' } } };"
  ]);

  write('Dates.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    "export default { title: 'Astro/Dates', component: Button };",
    '',
    "export const FromString = { args: { when: new Date('2024-01-15T00:00:00.000Z') } };",
    '',
    'export const FromParts = { args: { when: new Date(2024, 0, 15) } };',
    '',
    "export const DateOnly = { args: { when: new Date('2024-01-15') } };",
    '',
    "export const LocalTime = { args: { when: new Date('2024-01-15T10:00') } };",
    '',
    "export const MonthFirst = { args: { when: new Date('01-15-2024') } };",
    '',
    "export const MonthName = { args: { when: new Date('15-Jan-2024') } };",
    '',
    "export const WithOffset = { args: { when: new Date('2024-01-15T10:00:00+05:30') } };"
  ]);

  write('Unreadable.stories.jsx', [
    "import Button from './Button.astro';",
    "import { theme } from './theme.js';",
    '',
    'export default {',
    "  title: 'Astro/Unreadable',",
    '  component: Button',
    '};',
    '',
    'export const FromCall = { args: { variant: theme() } };',
    '',
    "export const Delegated = { parameters: { renderer: 'react' }, args: { variant: 'solid' } };"
  ]);

  write('Options.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    'export default {',
    "  title: 'Astro/Options',",
    '  component: Button,',
    "  args: { 'slot-default': 'Fallback' }",
    '};',
    '',
    "export const SlotsArg = { args: { slots: { default: 'Real content' } } };",
    '',
    'export const InlineObjects = {',
    "  parameters: { docs: { source: { objectProps: 'inline' } } },",
    '  args: { items: [1, 2] }',
    '};',
    '',
    '/** From the JSDoc. */',
    'export const BothDescriptions = {',
    "  parameters: { docs: { description: { story: 'From the parameter.' } } }",
    '};',
    '',
    'export const HandWritten = {',
    "  parameters: { docs: { source: { code: '<Button>Hand-written</Button>' } } }",
    '};',
    '',
    'export const CsfSource = {',
    "  parameters: { docs: { source: { type: 'code' } } }",
    '};'
  ]);

  write('Handlers.stories.jsx', [
    "import { fn } from 'storybook/test';",
    "import dedent from 'ts-dedent';",
    "import Button from './Button.astro';",
    '',
    'export default {',
    "  title: 'Astro/Handlers',",
    '  component: Button,',
    "  args: { variant: 'solid', onClick: fn() }",
    '};',
    '',
    'export const Spy = {};',
    '',
    'export const Method = {',
    '  args: { onHover() {} }',
    '};',
    '',
    'export const TaggedCode = {',
    '  parameters: { docs: { source: { code: dedent`<Button>Tagged</Button>` } } }',
    '};'
  ]);

  write('Shapes.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    'export default {',
    "  title: 'Astro/Shapes',",
    '  component: Button',
    '};',
    '',
    "export const CustomRender = { render: () => 'x', args: { label: 'a' } };",
    '',
    "export const RenderWithArgs = { render: (args) => args.label, args: { label: 'a' } };",
    '',
    "export const NoParams = () => 'x';"
  ]);

  write('HiddenParameters.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    "const delegated = { renderer: 'react' };",
    "const reactParams = { renderer: 'react' };",
    "const RENDERER = 'react';",
    '',
    'export default {',
    "  title: 'Astro/HiddenParameters',",
    '  component: Button',
    '};',
    '',
    "export const FromVariable = { parameters: delegated, args: { variant: 'solid' } };",
    '',
    "export const FromSpread = { parameters: { ...reactParams }, args: { variant: 'solid' } };",
    '',
    "export const RendererVariable = { parameters: { renderer: RENDERER }, args: { variant: 'solid' } };",
    '',
    "export const Readable = { parameters: { layout: 'centered' }, args: { variant: 'solid' } };"
  ]);

  write('HiddenMetaParameters.stories.jsx', [
    "import Button from './Button.astro';",
    '',
    "const shared = { renderer: 'react' };",
    '',
    'export default {',
    "  title: 'Astro/HiddenMetaParameters',",
    '  component: Button,',
    '  parameters: shared',
    '};',
    '',
    "export const Default = { args: { variant: 'solid' } };"
  ]);

  write('Widget.tsx', ['export const Widget = () => null;']);

  write('Widget.stories.jsx', [
    "import { Widget } from './Widget.tsx';",
    '',
    'export default {',
    "  title: 'React/Widget',",
    '  component: Widget',
    '};',
    '',
    'export const Default = {};'
  ]);
});

afterAll(() => rmSync(workingDir, { recursive: true, force: true }));

function storyEntry(importPath: string, title: string): IndexEntry {
  return {
    type: 'story',
    subtype: 'story',
    id: `${title.toLowerCase().replace(/\W+/g, '-')}--default`,
    name: 'Default',
    title,
    importPath: `./${importPath}`
  } as IndexEntry;
}

const build = (importPath: string, title: string) =>
  buildStoryDocsPayload({ entry: storyEntry(importPath, title) }, { workingDir });

describe('an Astro stories file', () => {
  test('gives each story the Astro snippet Show code prints for it', async () => {
    const payload = await build('Button.stories.jsx', 'Astro/Button');

    expect(payload).toMatchObject({ id: 'astro-button', name: 'Button', path: './Button.stories.jsx' });
    // Self-contained: core would put an `import` outside the frontmatter.
    expect(payload).not.toHaveProperty('import');
    expect(Object.keys(payload!.stories)).toEqual([
      'astro-button--default',
      'astro-button--outline',
      'astro-button--labeled'
    ]);

    expect(payload!.stories['astro-button--default']).toEqual({
      id: 'astro-button--default',
      name: 'Default',
      description: 'Default solid button.',
      snippet: [
        '---',
        "import Button from './Button.astro';",
        '---',
        '<Button variant="solid">',
        '  Click me',
        '</Button>'
      ].join('\n')
    });
  });

  test('merges meta args, follows spreads and hoists object props as Show code does', async () => {
    const payload = await build('Button.stories.jsx', 'Astro/Button');
    const outline = payload!.stories['astro-button--outline'];

    expect(outline.description).toBe('Outline variant at large size.');
    expect(outline.snippet).toBe(
      [
        '---',
        "import Button from './Button.astro';",
        '',
        'const items = [',
        '  1,',
        '  2',
        '];',
        '---',
        '<Button items={items} size="lg" variant="outline">',
        '  Read the docs',
        '</Button>'
      ].join('\n')
    );
  });

  test('keeps a story name and leaves out functions', async () => {
    const payload = await build('Button.stories.jsx', 'Astro/Button');

    // An unedited `slot-<name>` arg defers to `args.slots`, as in Show code
    // and the canvas, so a story that sets only the per-slot arg fills no slot.
    expect(payload!.stories['astro-button--labeled']).toMatchObject({
      name: 'With a label',
      snippet: expect.stringContaining('<Button variant="solid" />')
    });
  });

  test('warns instead of guessing when an arg cannot be read statically', async () => {
    const payload = await build('Unreadable.stories.jsx', 'Astro/Unreadable');
    const story = payload!.stories['astro-unreadable--from-call'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('theme()');
  });

  test('has no Astro snippet for a story delegated to a framework renderer', async () => {
    const payload = await build('Unreadable.stories.jsx', 'Astro/Unreadable');
    const story = payload!.stories['astro-unreadable--delegated'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('react');
  });
});

describe('the options Show code reads', () => {
  test('args.slots wins over a meta slot-<name> arg nobody edited', async () => {
    const payload = await build('Options.stories.jsx', 'Astro/Options');
    const snippet = payload!.stories['astro-options--slots-arg'].snippet;

    expect(snippet).toContain('Real content');
    expect(snippet).not.toContain('Fallback');
  });

  test('a story that sets objectProps: inline gets its object props inline', async () => {
    const payload = await build('Options.stories.jsx', 'Astro/Options');
    const snippet = payload!.stories['astro-options--inline-objects'].snippet;

    expect(snippet).toContain('items={[');
    expect(snippet).not.toContain('const items');
  });

  test('parameters.docs.description.story wins over the JSDoc, as on the Docs page', async () => {
    const payload = await build('Options.stories.jsx', 'Astro/Options');

    expect(payload!.stories['astro-options--both-descriptions'].description).toBe('From the parameter.');
  });

  test('a hand-written docs.source.code is the snippet', async () => {
    const payload = await build('Options.stories.jsx', 'Astro/Options');

    expect(payload!.stories['astro-options--hand-written']).toMatchObject({
      snippet: '<Button>Hand-written</Button>'
    });
    expect(payload!.stories['astro-options--hand-written'].warning).toBeUndefined();
  });

  test("docs.source.type: 'code' without code gets no snippet and no warning", async () => {
    const payload = await build('Options.stories.jsx', 'Astro/Options');
    const story = payload!.stories['astro-options--csf-source'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toBeUndefined();
  });
});

describe('snippet templates for Storybook 11 (issue #444)', () => {
  const buildWithTemplates = (importPath: string, title: string) =>
    buildStoryDocsPayload({ entry: storyEntry(importPath, title) }, { workingDir, templates: true });
  const joined = (template: Array<string | { text: string }>) =>
    template.map((segment) => (typeof segment === 'string' ? segment : segment.text)).join('');

  test('a generated snippet gets the template it was printed from, with a hole for each arg', async () => {
    const payload = await buildWithTemplates('Button.stories.jsx', 'Astro/Button');
    const outline = payload!.stories['astro-button--outline'] as { snippet?: string; template?: Array<string | { kind: string; arg?: string; text: string }> };

    expect(joined(outline.template!)).toBe(outline.snippet);
    expect(outline.template!.flatMap((segment) => (typeof segment === 'string' ? [] : [`${segment.kind} ${segment.arg ?? '*'}`]))).toEqual([
      'const items',
      'slotsArg slots',
      'attr items',
      'attr size',
      'attr variant',
      'attrs *',
      'children *'
    ]);
  });

  const guarded = (story: { template?: Array<string | { kind: string; arg?: string }> }) =>
    story.template?.flatMap((segment) =>
      typeof segment !== 'string' && segment.kind === 'unfollowable' ? [segment.arg] : []
    );

  test('an arg with an argTypes mapping gets a guard, so a change to it shows the snippet as written', async () => {
    const payload = await buildWithTemplates('ArgTypes.stories.jsx', 'Astro/ArgTypes');

    expect(guarded(payload!.stories['astro-argtypes--mapped'])).toEqual(['icon']);
  });

  test('an arg with an argTypes if, and the arg it depends on, get guards', async () => {
    const payload = await buildWithTemplates('ArgTypes.stories.jsx', 'Astro/ArgTypes');

    expect(guarded(payload!.stories['astro-argtypes--conditional'])).toEqual(['icon', 'label', 'showLabel']);
  });

  test('argTypes assigned after the story (CSF2 style) get guards too', async () => {
    const payload = await buildWithTemplates('Assigned.stories.jsx', 'Astro/Assigned');
    const story = payload!.stories['astro-assigned--mapped'];

    expect(guarded(story)).toEqual(['icon']);
  });

  test('a repeated argType key is read as JavaScript reads it, from its last value', async () => {
    const payload = await buildWithTemplates('ArgTypes.stories.jsx', 'Astro/ArgTypes');

    expect(guarded(payload!.stories['astro-argtypes--repeated'])).toEqual(['icon', 'label', 'showLabel']);
  });

  test.each([
    ['an if on a global', 'astro-argtypes--on-a-global'],
    ['argTypes held in a variable', 'astro-argtypes--shared'],
    ['an argType held in a variable', 'astro-argtypes--shared-arg-type']
  ])('a story with %s gets its snippet but no template', async (_, id) => {
    const payload = await buildWithTemplates('ArgTypes.stories.jsx', 'Astro/ArgTypes');

    expect(payload!.stories[id].snippet).toBeDefined();
    expect(payload!.stories[id]).not.toHaveProperty('template');
  });

  test('a hand-written docs.source.code gets no template, so it stays as written', async () => {
    const payload = await buildWithTemplates('Options.stories.jsx', 'Astro/Options');

    expect(payload!.stories['astro-options--hand-written']).not.toHaveProperty('template');
  });

  test('without templates asked for, as on Storybook 10, no story gets one', async () => {
    const payload = await build('Button.stories.jsx', 'Astro/Button');

    expect(payload!.stories['astro-button--outline']).not.toHaveProperty('template');
  });
});

describe('dates', () => {
  test('a date from a string or timestamp prints as that date', async () => {
    const payload = await build('Dates.stories.jsx', 'Astro/Dates');

    expect(payload!.stories['astro-dates--from-string'].snippet).toContain('2024-01-15T00:00:00.000Z');
  });

  test('a date-only string prints as that day, as the browser reads it (UTC)', async () => {
    const payload = await build('Dates.stories.jsx', 'Astro/Dates');

    expect(payload!.stories['astro-dates--date-only'].snippet).toContain('2024-01-15T00:00:00.000Z');
  });

  test('a date-time with an offset prints as that instant', async () => {
    const payload = await build('Dates.stories.jsx', 'Astro/Dates');

    expect(payload!.stories['astro-dates--with-offset'].snippet).toContain('2024-01-15T04:30:00.000Z');
  });

  // Each is read in the local time zone, so the build machine's time could
  // differ from the canvas's. '-2024' at the end isn't an offset.
  test.each([
    ['local-time', '2024-01-15T10:00'],
    ['month-first', '01-15-2024'],
    ['month-name', '15-Jan-2024']
  ])("a date string without a time zone (%s) isn't read in the build machine's zone", async (story, text) => {
    const payload = await build('Dates.stories.jsx', 'Astro/Dates');
    const docs = payload!.stories[`astro-dates--${story}`];

    expect(docs.snippet).toBeUndefined();
    expect(docs.warning).toContain(text);
  });

  test('a date built from parts is not read as a timestamp from its first part', async () => {
    const payload = await build('Dates.stories.jsx', 'Astro/Dates');
    const story = payload!.stories['astro-dates--from-parts'];

    expect(story.snippet ?? '').not.toContain('1970');
    expect(story.warning).toContain('new Date(2024, 0, 15)');
  });
});

describe('function args and unreadable source', () => {
  test('a meta-level fn() spy is left out, as Show code leaves it out', async () => {
    const payload = await build('Handlers.stories.jsx', 'Astro/Handlers');
    const story = payload!.stories['astro-handlers--spy'];

    expect(story.warning).toBeUndefined();
    expect(story.snippet).toContain('<Button variant="solid" />');
    expect(story.snippet).not.toContain('onClick');
  });

  test('a method-shorthand arg is left out instead of removing the snippet', async () => {
    const payload = await build('Handlers.stories.jsx', 'Astro/Handlers');
    const story = payload!.stories['astro-handlers--method'];

    expect(story.warning).toBeUndefined();
    expect(story.snippet).toContain('<Button variant="solid" />');
    expect(story.snippet).not.toContain('onHover');
  });

  test('a docs.source.code that cannot be read statically gets a warning, not a generated snippet', async () => {
    const payload = await build('Handlers.stories.jsx', 'Astro/Handlers');
    const story = payload!.stories['astro-handlers--tagged-code'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('parameters.docs.source.code');
  });
});

describe('a story whose snippet the stories file cannot show', () => {
  test('a render function that takes no args gets a warning, not a snippet from its args', async () => {
    const payload = await build('Shapes.stories.jsx', 'Astro/Shapes');
    const story = payload!.stories['astro-shapes--custom-render'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('`render` function');
  });

  test('a CSF2 function story with no args gets a warning', async () => {
    const payload = await build('Shapes.stories.jsx', 'Astro/Shapes');
    const story = payload!.stories['astro-shapes--no-params'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('`render` function');
  });

  test('a render function that takes args keeps its snippet, as in Show code', async () => {
    const payload = await build('Shapes.stories.jsx', 'Astro/Shapes');
    const story = payload!.stories['astro-shapes--render-with-args'];

    expect(story.warning).toBeUndefined();
    expect(story.snippet).toContain('<Button label="a" />');
  });

  test.each([
    ['parameters set from a variable', 'astro-hiddenparameters--from-variable'],
    ['parameters that spread another object', 'astro-hiddenparameters--from-spread'],
    ['a renderer set from a variable', 'astro-hiddenparameters--renderer-variable']
  ])('%s gets a warning, since the story may be delegated', async (_, id) => {
    const payload = await build('HiddenParameters.stories.jsx', 'Astro/HiddenParameters');
    const story = payload!.stories[id];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toBe('No static snippet: `parameters` could not be read statically.');
  });

  test('parameters written inline keep the snippet', async () => {
    const payload = await build('HiddenParameters.stories.jsx', 'Astro/HiddenParameters');
    const story = payload!.stories['astro-hiddenparameters--readable'];

    expect(story.warning).toBeUndefined();
    expect(story.snippet).toContain('<Button variant="solid" />');
  });

  test("a meta's parameters set from a variable gets every story a warning", async () => {
    const payload = await build('HiddenMetaParameters.stories.jsx', 'Astro/HiddenMetaParameters');
    const story = payload!.stories['astro-hiddenmetaparameters--default'];

    expect(story.snippet).toBeUndefined();
    expect(story.warning).toContain('`parameters` could not be read statically');
  });
});

describe('a stories file this provider leaves to the next one', () => {
  test('documents a component that is not .astro', async () => {
    expect(await build('Widget.stories.jsx', 'React/Widget')).toBeUndefined();
  });

  test('no longer exists', async () => {
    expect(await build('Gone.stories.jsx', 'Astro/Gone')).toBeUndefined();
  });
});

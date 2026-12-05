import { describe, expect, test } from 'vitest';
import {
  generateAstroSource,
  generateAstroTemplate,
  printAstroHole,
  UnprintableArgError,
  type AstroSnippetTemplate,
  type AstroSourceOptions
} from './generateAstroSource.ts';

type Args = Record<string, unknown>;

/**
 * Fills a template as Storybook 11's `fillTemplate` does: a hole whose arg a
 * control didn't change keeps its text, a spread hole gets every arg a control
 * set, and a printed hole gets its `space` unless it prints nothing. The test
 * at the end of this file checks the two agree on Storybook 11.
 */
function fill(template: AstroSnippetTemplate, changed: Args, unset: string[] = []): string {
  const set = Object.fromEntries(Object.entries(changed).filter(([, value]) => value !== undefined));

  return template
    .map((segment) => {
      if (typeof segment === 'string') {
        return segment;
      }

      const { text, space, ...hole } = segment;
      let printed: string | undefined;

      if ('spread' in hole && hole.spread) {
        printed = Object.keys(set).length > 0 ? printAstroHole(hole, set) : undefined;
      } else if ('arg' in hole && (Object.hasOwn(changed, hole.arg) || unset.includes(hole.arg))) {
        printed = printAstroHole(hole, changed[hole.arg]);
      }

      if (printed === undefined) {
        return text;
      }

      return printed && space ? space + printed : printed;
    })
    .join('');
}

/** The snippet a story shows after Controls change `changed`, from its args as written. */
function snippetAfterEdit(
  storyArgs: Args,
  changed: Args,
  options: AstroSourceOptions = {},
  unset: string[] = []
): string {
  const template = generateAstroTemplate('Card', storyArgs, {
    importPath: './Card.astro',
    initialArgs: storyArgs,
    ...options
  });

  return fill(template, changed, unset);
}

describe('the snippet template (issue #444)', () => {
  test.each([
    ['no args', {}],
    ['strings and booleans', { title: 'Hello', featured: true, hidden: false }],
    ['object props in the frontmatter', { author: { name: 'Ada' }, tags: ['a', 'b'], title: 'Hi' }],
    ['a tag too long for one line', { title: 'A long title that pushes the tag', subtitle: 'past eighty characters' }],
    ['slots', { title: 'Hi', slots: { default: '<p>Body</p>', footer: 'Foot' } }],
    ['values the snippet leaves out', { empty: '', missing: undefined, onClick: () => {}, title: 'Hi' }]
  ])('joining the template gives the snippet: %s', (_, args) => {
    const options = { importPath: './Card.astro', initialArgs: args };
    const template = generateAstroTemplate('Card', args, options);
    const joined = template.map((segment) => (typeof segment === 'string' ? segment : segment.text)).join('');

    expect(joined).toBe(generateAstroSource('Card', args, options));
  });

  test('a template is plain data, so it survives the trip to the browser as JSON', () => {
    const template = generateAstroTemplate(
      'Card',
      { author: { name: 'Ada' }, title: 'Hi', slots: { default: 'Body' } },
      { importPath: './Card.astro' }
    );

    expect(JSON.parse(JSON.stringify(template))).toEqual(template);
  });

  test('a prop a control changes prints its new value in place', () => {
    expect(snippetAfterEdit({ title: 'Hello', variant: 'outline' }, { title: 'Goodbye' })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card title="Goodbye" variant="outline" />'].join('\n')
    );
  });

  test('a prop a control clears leaves no gap in the tag', () => {
    expect(snippetAfterEdit({ title: 'Hello', variant: 'outline' }, {}, {}, ['title'])).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card variant="outline" />'].join('\n')
    );
  });

  test('a boolean switched on prints bare, and switched off prints as an expression', () => {
    expect(snippetAfterEdit({ featured: false, title: 'Hi' }, { featured: true })).toContain(
      '<Card featured title="Hi" />'
    );
    expect(snippetAfterEdit({ featured: true, title: 'Hi' }, { featured: false })).toContain(
      '<Card featured={false} title="Hi" />'
    );
  });

  test('a prop the story leaves out prints in its alphabetical place once a control sets it', () => {
    expect(snippetAfterEdit({ size: 'lg', subtitle: '', title: 'Hi' }, { subtitle: 'More' })).toContain(
      '<Card size="lg" subtitle="More" title="Hi" />'
    );
  });

  test('a prop the story has no arg for prints after the others once a control sets it', () => {
    expect(snippetAfterEdit({ title: 'Hi' }, { count: 3, badge: 'New' })).toContain(
      '<Card title="Hi" badge="New" count={3} />'
    );
  });

  test('an edited object prop updates its frontmatter const', () => {
    expect(snippetAfterEdit({ author: { name: 'Ada' }, title: 'Hi' }, { author: { name: 'Grace' } })).toBe(
      [
        '---',
        "import Card from './Card.astro';",
        '',
        'const author = {',
        '  name: "Grace"',
        '};',
        '---',
        '<Card author={author} title="Hi" />'
      ].join('\n')
    );
  });

  test('an object prop a control clears drops its frontmatter const', () => {
    expect(snippetAfterEdit({ author: { name: 'Ada' }, title: 'Hi' }, {}, {}, ['author'])).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card title="Hi" />'].join('\n')
    );
  });

  test.each([
    ['the first of two', { author: undefined }, ['author']],
    ['the second of two', { tags: 'none' }, []],
    ['both', {}, ['author', 'tags']]
  ])('clearing %s object props prints the frontmatter a fresh snippet prints', (_, changed, unset) => {
    const storyArgs = { author: { name: 'Ada' }, tags: ['a', 'b'], title: 'Hi' };
    const currentArgs = { ...storyArgs, ...changed };

    for (const name of unset) {
      delete currentArgs[name as keyof typeof currentArgs];
    }

    expect(snippetAfterEdit(storyArgs, changed, {}, unset)).toBe(
      generateAstroSource('Card', currentArgs, { importPath: './Card.astro', initialArgs: storyArgs })
    );
  });

  test('two object props each get their own const, a blank line apart', () => {
    expect(generateAstroSource('Card', { author: { name: 'Ada' }, tags: ['a'] }, { importPath: './Card.astro' })).toBe(
      [
        '---',
        "import Card from './Card.astro';",
        '',
        'const author = {',
        '  name: "Ada"',
        '};',
        '',
        'const tags = [',
        '  "a"',
        '];',
        '---',
        '<Card author={author} tags={tags} />'
      ].join('\n')
    );
  });

  test('an object prop that becomes a string drops its const and prints the string', () => {
    expect(snippetAfterEdit({ author: { name: 'Ada' } }, { author: 'Ada' })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card author="Ada" />'].join('\n')
    );
  });

  test('with objectProps inline, an edited object is written out in its attribute', () => {
    expect(
      snippetAfterEdit({ media: { width: 600 }, title: 'Hi' }, { media: { width: 800 } }, { objectProps: 'inline' })
    ).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card', '  media={{', '    width: 800', '  }}', '  title="Hi"', '/>'].join(
        '\n'
      )
    );
  });

  test('an array a control gives a prop the story left empty prints in its attribute on a one-line tag', () => {
    expect(snippetAfterEdit({ items: null, title: 'Hi' }, { items: ['a', 'b'] })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card items={[', '  "a",', '  "b"', ']} title="Hi" />'].join(
        '\n'
      )
    );
  });

  test('an object a control gives a prop the story has no arg for prints in its attribute on a one-line tag', () => {
    expect(snippetAfterEdit({ title: 'Hi' }, { author: { name: 'Ada' } })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card title="Hi" author={{', '  name: "Ada"', '}} />'].join(
        '\n'
      )
    );
  });

  test('an object a control gives a prop on a tag laid out one attribute per line is indented past its attribute', () => {
    const args = { subtitle: 'past eighty characters', title: 'A long title that pushes the tag' };

    expect(snippetAfterEdit(args, { author: { name: 'Ada' } })).toBe(
      [
        '---',
        "import Card from './Card.astro';",
        '---',
        '<Card',
        '  subtitle="past eighty characters"',
        '  title="A long title that pushes the tag"',
        '  author={{',
        '    name: "Ada"',
        '  }}',
        '/>'
      ].join('\n')
    );
  });

  test('a tag laid out one attribute per line keeps that layout', () => {
    const args = { subtitle: 'past eighty characters', title: 'A long title that pushes the tag' };

    expect(snippetAfterEdit(args, { subtitle: 'Short' })).toBe(
      [
        '---',
        "import Card from './Card.astro';",
        '---',
        '<Card',
        '  subtitle="Short"',
        '  title="A long title that pushes the tag"',
        '/>'
      ].join('\n')
    );
  });

  test('a slot a control edits replaces that slot and keeps the others', () => {
    const args = { title: 'Hi', slots: { default: '<p>Body</p>', footer: 'Foot' } };

    expect(snippetAfterEdit(args, { 'slot-footer': 'New foot' })).toBe(
      [
        '---',
        "import Card from './Card.astro';",
        '---',
        '<Card title="Hi">',
        '  <p>Body</p>',
        '  <Fragment slot="footer">New foot</Fragment>',
        '</Card>'
      ].join('\n')
    );
  });

  test('a slot the story leaves empty prints in its place once a control fills it', () => {
    const storyArgs = { title: 'Hi', slots: { header: '', default: '<p>Body</p>' } };
    const changed = { 'slot-header': 'Title' };
    const fresh = generateAstroSource('Card', { ...storyArgs, ...changed }, {
      importPath: './Card.astro',
      initialArgs: storyArgs
    });

    expect(snippetAfterEdit(storyArgs, changed)).toBe(fresh);
    expect(fresh).toContain('<Fragment slot="header">Title</Fragment>\n  <p>Body</p>');
  });

  test('editing a prop keeps the slots as written', () => {
    const args = { title: 'Hi', slots: { default: '<p>Body</p>' } };

    expect(snippetAfterEdit(args, { title: 'Bye' })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card title="Bye">', '  <p>Body</p>', '</Card>'].join('\n')
    );
  });

  test('a self-closing tag opens up when a control gives it children', () => {
    expect(snippetAfterEdit({ title: 'Hi' }, { slots: { default: 'Body' } })).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card title="Hi">', '  Body', '</Card>'].join('\n')
    );
  });

  test.each([
    ['a stray slot arg for a slot that holds a component', { 'slot-icon': 'stray' }],
    ['that and an edited text slot', { 'slot-icon': 'stray', 'slot-default': 'New body' }],
    ['the slots emptied in the JSON editor', { slots: {} }]
  ])('slots print as a fresh snippet prints them: %s (#267)', (_, changed) => {
    const storyArgs = { title: 'Hi', slots: { default: '<p>Body</p>', icon: { component: 'Icon' } } };
    const fresh = generateAstroSource('Card', { ...storyArgs, ...changed }, {
      importPath: './Card.astro',
      initialArgs: storyArgs
    });

    expect(snippetAfterEdit(storyArgs, changed)).toBe(fresh);
  });

  test('a stray slot arg leaves a slot that holds a component as it is (#267)', () => {
    const storyArgs = { title: 'Hi', slots: { icon: { component: 'Icon' } } };

    expect(snippetAfterEdit(storyArgs, { 'slot-icon': 'stray' })).toContain(
      '<Fragment slot="icon"><!-- component slot content --></Fragment>'
    );
  });

  test('slot args are never printed as attributes', () => {
    expect(snippetAfterEdit({ title: 'Hi' }, { 'slot-default': 'Body' })).not.toContain('slot-default=');
  });

  test('a function a control sets is left out, as the snippet leaves it out', () => {
    expect(snippetAfterEdit({ title: 'Hi' }, { onClick: () => {} })).toContain('<Card title="Hi" />');
  });

  test('a value no literal can stand for throws UnprintableArgError naming the arg', () => {
    const cyclic: Record<string, unknown> = {};

    cyclic.self = cyclic;

    expect(() => snippetAfterEdit({ author: { name: 'Ada' } }, { author: cyclic })).toThrow(UnprintableArgError);
    expect(() => snippetAfterEdit({ title: 'Hi' }, { extra: cyclic })).toThrow(
      'The snippet cannot show the current value of the `extra` arg.'
    );
  });

  test.each([
    [
      'a toJSON that throws',
      {
        toJSON() {
          throw new Error('toJSON failed');
        }
      }
    ],
    [
      'a getter that throws',
      {
        get name() {
          throw new Error('getter failed');
        }
      }
    ]
  ])('%s throws UnprintableArgError naming the arg, for every kind of hole', (_, value) => {
    const message = (arg: string) => `The snippet cannot show the current value of the \`${arg}\` arg.`;

    // `const` and `attr` holes
    expect(() => snippetAfterEdit({ author: { name: 'Ada' } }, { author: value })).toThrow(message('author'));
    // an `attr` hole of a prop the story leaves out
    expect(() => snippetAfterEdit({ author: null, title: 'Hi' }, { author: value })).toThrow(message('author'));
    // the `attrs` hole
    expect(() => snippetAfterEdit({ title: 'Hi' }, { extra: value })).toThrow(message('extra'));
  });

  test('slots a control sets that throw while being read throw UnprintableArgError for slots', () => {
    const slots = {
      get default() {
        throw new Error('getter failed');
      }
    };

    expect(() => snippetAfterEdit({ title: 'Hi' }, { slots })).toThrow(
      'The snippet cannot show the current value of the `slots` arg.'
    );
  });

  test("unsetting a story's slots arg throws UnprintableArgError for slots, as the canvas drops the content", () => {
    const story = { title: 'Hi', slots: { default: '<p>Body</p>' } };

    expect(() => snippetAfterEdit(story, {}, {}, ['slots'])).toThrow(new UnprintableArgError('slots'));
  });

  test('a slots arg a control sets still prints through the children', () => {
    const story = { title: 'Hi', slots: { default: '<p>Body</p>' } };

    expect(snippetAfterEdit(story, { slots: { default: '<p>New</p>' } })).toContain('<p>New</p>');
  });

  test('a story without slots gets no slots guard, so its snippet is unchanged', () => {
    const template = generateAstroTemplate('Card', { title: 'Hi' }, { importPath: './Card.astro', initialArgs: { title: 'Hi' } });

    expect(template.some((segment) => typeof segment !== 'string' && segment.kind === 'slotsArg')).toBe(false);
  });

  test('a change to an arg the template cannot follow throws UnprintableArgError naming it', () => {
    const story = { icon: 'Check', title: 'Hi' };
    const options = { unfollowableArgs: ['icon'] };

    expect(() => snippetAfterEdit(story, { icon: 'Arrow' }, options)).toThrow(new UnprintableArgError('icon'));
    expect(() => snippetAfterEdit(story, {}, options, ['icon'])).toThrow(new UnprintableArgError('icon'));
    expect(snippetAfterEdit(story, { title: 'Bye' }, options)).toContain('<Card icon="Check" title="Bye" />');
  });

  test('guard holes leave the snippet as written unchanged', () => {
    const story = { icon: 'Check', slots: { default: '<p>Body</p>' } };
    const options = { importPath: './Card.astro', initialArgs: story, unfollowableArgs: ['icon'] };

    expect(fill(generateAstroTemplate('Card', story, options), {})).toBe(generateAstroSource('Card', story, options));
  });

  test('the error carries the name Storybook recognizes it by', () => {
    expect(new UnprintableArgError('title').name).toBe('UnprintableArgError');
  });

  test('a printer another renderer registers later leaves the Astro printer in place', async () => {
    await import('./registerPrintHole.ts');
    const slot = Symbol.for('storybook/docs-tools/print-hole');

    (globalThis as Record<symbol, unknown>)[slot] = () => 'react';

    expect((globalThis as Record<symbol, unknown>)[slot]).toBe(printAstroHole);
  });

  test("importing the registration module stores the printer where Storybook's registry keeps it", async () => {
    await import('./registerPrintHole.ts');

    expect((globalThis as Record<symbol, unknown>)[Symbol.for('storybook/docs-tools/print-hole')]).toBe(
      printAstroHole
    );
  });
});

// Storybook 10 has no snippet templates, so this only runs where the
// renderer's suite runs against Storybook 11, and is skipped in the
// storybook-10 CI job. The specifier is a variable so Vite doesn't try to
// resolve it on Storybook 10.
const snippetsEntry = 'storybook/internal/docs-tools/snippets';
const storybookSnippets: {
  isSnippetTemplate(value: unknown): boolean;
  stripHoles(template: unknown): string;
  fillTemplate(template: unknown, changes: { args: Args; unset?: string[] }, printHole: unknown): string;
  getPrintHole(): unknown;
} | undefined = await import(/* @vite-ignore */ snippetsEntry).catch(() => undefined);

describe.skipIf(!storybookSnippets)('with Storybook 11 filling the template', () => {
  test('the template has the shape Storybook accepts and prints the snippet', () => {
    const args = { author: { name: 'Ada' }, title: 'Hi', slots: { default: 'Body' } };
    const options = { importPath: './Card.astro', initialArgs: args };
    const template = generateAstroTemplate('Card', args, options);

    expect(storybookSnippets!.isSnippetTemplate(template)).toBe(true);
    expect(storybookSnippets!.stripHoles(template)).toBe(generateAstroSource('Card', args, options));
  });

  test("Storybook's fillTemplate prints what this file's fill prints", () => {
    const args = { author: { name: 'Ada' }, title: 'Hi', slots: { default: 'Body' } };
    const template = generateAstroTemplate('Card', args, { importPath: './Card.astro', initialArgs: args });
    const changes = { args: { author: { name: 'Grace' }, count: 2, 'slot-default': 'New' }, unset: ['title'] };

    expect(storybookSnippets!.fillTemplate(template, changes, printAstroHole)).toBe(
      fill(template, changes.args, changes.unset)
    );
  });

  test("a printer registered through Storybook's registerPrintHole leaves the Astro printer in place", async () => {
    await import('./registerPrintHole.ts');
    const { registerPrintHole } = (await import(/* @vite-ignore */ snippetsEntry)) as {
      registerPrintHole(printHole: unknown): void;
    };

    registerPrintHole(() => 'react');

    expect(storybookSnippets!.getPrintHole()).toBe(printAstroHole);
  });

  test('importing the registration module registers the printer with Storybook', async () => {
    await import('./registerPrintHole.ts');

    expect(storybookSnippets!.getPrintHole()).toBe(printAstroHole);
  });
});

import { describe, expect, test } from 'vitest';
import { readSlots } from './slots.ts';

describe('readSlots', () => {
  test('lists the default slot and named slots, in the order they appear', () => {
    const source = [
      '---',
      'const { title } = Astro.props;',
      '---',
      '<section>',
      '  <header><slot name="header" /></header>',
      '  <slot />',
      "  <footer><slot name='footer'>Fallback</slot></footer>",
      '</section>'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'header', description: '' },
      { name: 'default', description: '' },
      { name: 'footer', description: '' }
    ]);
  });

  test('reads a description from an @slot comment directly before the slot', () => {
    const source = [
      '<article>',
      '  {/* @slot The card body */}',
      '  <slot />',
      '  <!-- @slot Actions shown under the body -->',
      '  <slot name="actions" />',
      '  {/* A note about layout, not a slot description */}',
      '  <slot name="aside" />',
      '</article>'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'The card body' },
      { name: 'actions', description: 'Actions shown under the body' },
      { name: 'aside', description: '' }
    ]);
  });

  test('reads an @slot comment Prettier wrapped in its braces (issue #458)', () => {
    const source = [
      '<article>',
      '  {',
      '    /* @slot Content such as headings and body text. */',
      '  }',
      '  <slot />',
      '  { /*',
      '      @slot Actions shown under the body.',
      '  */ }',
      '  <slot name="actions" />',
      '</article>'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content such as headings and body text.' },
      { name: 'actions', description: 'Actions shown under the body.' }
    ]);
  });

  test('reads an @slot description wrapped across lines, without its indentation or leading stars (issue #458)', () => {
    const source = [
      '{',
      '  /*',
      '   * @slot Content such as headings',
      '   * and body text.',
      '   */',
      '}',
      '<slot />',
      '{',
      '  /* @slot The footer, under',
      '     *always* the body. */',
      '}',
      '<slot name="footer" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content such as headings\nand body text.' },
      { name: 'footer', description: 'The footer, under\n*always* the body.' }
    ]);
  });

  test('keeps a wrapped description\'s Markdown bullets and nesting', () => {
    const source = [
      '{/* @slot Accepts:',
      '  * a heading',
      '  * body text */}',
      '<slot />',
      '{/* @slot Variants:',
      '  - primary',
      '    - with icon',
      '  - secondary */}',
      '<slot name="variant" />',
      '{',
      '  /*',
      '   * @slot Actions:',
      '   *   * save',
      '   *   * cancel',
      '   */',
      '}',
      '<slot name="actions" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Accepts:\n* a heading\n* body text' },
      { name: 'variant', description: 'Variants:\n- primary\n  - with icon\n- secondary' },
      { name: 'actions', description: 'Actions:\n  * save\n  * cancel' }
    ]);
  });

  test('reads an @slot description from a JSDoc block opened with /**', () => {
    const source = [
      '{/** @slot One line */}',
      '<slot name="one" />',
      '{/**',
      ' * @slot Content such as headings',
      ' * and body text.',
      ' */}',
      '<slot />',
      '{',
      '  /** @slot The footer, under',
      '   * the body. */',
      '}',
      '<slot name="footer" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'one', description: 'One line' },
      { name: 'default', description: 'Content such as headings\nand body text.' },
      { name: 'footer', description: 'The footer, under\nthe body.' }
    ]);
  });

  test('reads a JSDoc comment the same with CRLF line endings', () => {
    const source = ['{/*', ' * @slot First paragraph.', ' *', ' * Second paragraph.', ' */}', '<slot />'].join('\r\n');

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'First paragraph.\n\nSecond paragraph.' }]);
  });

  test('keeps an indented code block in a wrapped description', () => {
    const source = [
      '{/* @slot Content, such as',
      '   a card:',
      '',
      '       <Card />',
      '*/}',
      '<slot />',
      '{/**',
      ' * @slot Actions, such as:',
      ' *',
      ' *     <Button />',
      ' */}',
      '<slot name="actions" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content, such as\na card:\n\n    <Card />' },
      { name: 'actions', description: 'Actions, such as:\n\n    <Button />' }
    ]);
  });

  test('reads a /* comment with a * gutter that closes in the gutter column as JSDoc', () => {
    const source = ['{/* @slot Content such as headings', '  * and body text.', '  */}', '<slot />'].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'Content such as headings\nand body text.' }]);
  });

  test('reads an @slot tag alone on its line', () => {
    const source = [
      '{/*',
      ' * @slot',
      ' * Content such as headings.',
      ' */}',
      '<slot />',
      '{/* @slot',
      '    The footer. */}',
      '<slot name="footer" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content such as headings.' },
      { name: 'footer', description: 'The footer.' }
    ]);
  });

  test('reads a comment of nothing but spaces without stalling', () => {
    const spaces = ' '.repeat(20_000);
    const source = [`{/*${spaces}*/}`, `{/* @slot The body.${spaces}*/}`, '<slot />'].join('\n');
    const started = performance.now();

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'The body.' }]);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test('keeps a code block under an @slot tag alone on a deeper line', () => {
    const source = ['{/*', '        @slot', '        Content, such as:', '', '            <Card />', '*/}', '<slot />'].join(
      '\n'
    );

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'Content, such as:\n\n    <Card />' }]);
  });

  test('reads continuation lines aligned under the description text', () => {
    const source = [
      '{/* @slot Content such as headings',
      '          and body text.',
      '',
      '          A second paragraph. */}',
      '<slot />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content such as headings\nand body text.\n\nA second paragraph.' }
    ]);
  });

  test('reads stars lined up over a closing */ on its own line as a gutter, in any column', () => {
    const source = [
      '{/* @slot Content such as headings',
      ' * and body text.',
      ' */}',
      '<slot />',
      '{/* @slot Accepts:',
      '    * - a heading',
      '    * - body text',
      '    */}',
      '<slot name="list" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content such as headings\nand body text.' },
      { name: 'list', description: 'Accepts:\n- a heading\n- body text' }
    ]);
  });

  test('keeps a code block that is the only text after the @slot line', () => {
    const source = ['{/* @slot Example:', '', '        <Card />', '*/}', '<slot />'].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'Example:\n\n    <Card />' }]);
  });

  test('reads a /** comment written without a gutter', () => {
    const source = ['{/** @slot Content such as headings.', '', '     A second paragraph. */}', '<slot />'].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'default', description: 'Content such as headings.\n\nA second paragraph.' }]);
  });

  test('reads an indented description under an @slot tag alone on its line', () => {
    const source = [
      '{/* @slot',
      '          Body text */}',
      '<slot />',
      '<!-- @slot',
      '        Body text',
      '-->',
      '<slot name="html" />',
      '{/**',
      ' * @slot',
      ' *     Body text',
      ' */}',
      '<slot name="gutter" />',
      '{/* @slot\u00a0Body text */}',
      '<slot name="nbsp" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Body text' },
      { name: 'html', description: 'Body text' },
      { name: 'gutter', description: 'Body text' },
      { name: 'nbsp', description: 'Body text' }
    ]);
  });

  test('reads a second paragraph aligned under a one-line first paragraph', () => {
    const source = [
      '{/* @slot Content.',
      '',
      '          A second paragraph, then code:',
      '',
      '              <Card />',
      '*/}',
      '<slot />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Content.\n\nA second paragraph, then code:\n\n    <Card />' }
    ]);
  });

  test('keeps the indentation of code and nested lists that follow a one-line first paragraph', () => {
    const source = [
      '{/* @slot Example:',
      '',
      '        <Card />',
      '        <Card />',
      '*/}',
      '<slot />',
      '  {/* @slot Variants:',
      '',
      '        - primary',
      '          - with icon',
      '  */}',
      '  <slot name="variants" />',
      '{/* @slot Content.',
      '',
      '          A second paragraph',
      '          over two lines.',
      '*/}',
      '<slot name="content" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'default', description: 'Example:\n\n    <Card />\n    <Card />' },
      { name: 'variants', description: 'Variants:\n\n  - primary\n    - with icon' },
      { name: 'content', description: 'Content.\n\nA second paragraph\nover two lines.' }
    ]);
  });

  test('ignores an @slot comment separated from the slot by other markup', () => {
    const source = ['{/* @slot Not this one */}', '<p>Intro</p>', '<slot />'].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'default', description: '' }]);
  });

  test('skips commented-out slots and slots with a computed name', () => {
    const source = [
      '<!-- <slot name="old" /> -->',
      '{/* <slot name="older" /> */}',
      '<slot name={dynamicName} />',
      '<slot name="kept" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'kept', description: '' }]);
  });

  test('still finds slots after a comment inside an expression', () => {
    const source = [
      '<ul>{/* render rows */ items.map((item) => <li>{item}</li>)}</ul>',
      '<slot name="header" />',
      '<slot />',
      '{/* @slot Footer area */}',
      '<slot name="footer" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'header', description: '' },
      { name: 'default', description: '' },
      { name: 'footer', description: 'Footer area' }
    ]);
  });

  test('lists each slot once, keeping the first description found', () => {
    const source = ['<slot name="icon" />', '{/* @slot The leading icon */}', '<slot name="icon" />'].join('\n');

    expect(readSlots(source)).toEqual([{ name: 'icon', description: 'The leading icon' }]);
  });

  test('includes slots the frontmatter reads through Astro.slots', () => {
    const source = [
      '---',
      "const html = await Astro.slots.render('content');",
      'const hasFooter = Astro.slots.has("footer");',
      '---',
      '<Fragment set:html={html} />',
      '<slot name="footer" />'
    ].join('\n');

    expect(readSlots(source)).toEqual([
      { name: 'footer', description: '' },
      { name: 'content', description: '' }
    ]);
  });

  test('doesn\'t read a <slot> written in a frontmatter string as a slot', () => {
    const source = ['---', "const example = '<slot name=\"fake\" />';", '---', '<div />'].join('\n');

    expect(readSlots(source)).toEqual([]);
  });
});

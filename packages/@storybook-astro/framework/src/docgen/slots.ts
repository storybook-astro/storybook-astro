import type { AstroDocgenSlot } from './types.ts';
import { findClosingFence } from './virtualFile.ts';

// A comment Astro strips (`{/* … */}`) or keeps (`<!-- … -->`), or a `<slot>`
// element. Matching comments in the same pass means a commented-out `<slot>`
// is consumed as part of its comment and never counts. The `{/* … */}` body
// can't cross a `*/`: a comment that opens an expression
// (`{/* rows */ items.map(…)}`) isn't a whole-expression comment, and letting it
// run on to the next `*/}` would swallow every slot in between. Whitespace
// may sit between the braces and the comment, as Prettier writes a comment it
// wraps (`{\n  /* @slot … */\n}`, issue #458).
const COMMENT_OR_SLOT = /\{\s*\/\*((?:(?!\*\/)[\s\S])*)\*\/\s*\}|<!--([\s\S]*?)-->|<slot\b([^>]*)>/g;
// The comment's body after `/*`: a JSDoc block's own `*` (`/** @slot`), its
// first gutter `*` (`/*\n * @slot`), or both (`/**\n * @slot`) may come first.
// Each whitespace run sits between two fixed characters, so a long run of
// spaces in a comment without `@slot` fails in one pass instead of trying
// every way to split it. Only spaces follow `@slot` on its line, so an `@slot`
// alone on its line leaves the next line, gutter and all, to the continuation
// lines.
const SLOT_DESCRIPTION = /^\s*(?:(\*)\s*)?(?:(\*)\s*)?@slot\b[ \t]*([\s\S]*)$/;
const GUTTER_LINE = /^[ \t]*\*(?: |$)/;
const NAME_ATTRIBUTE = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|(\{))/;
const SLOTS_API_CALL = /\bAstro\.slots\.(?:render|has)\(\s*(?:'([^']+)'|"([^"]+)"|`([^`$]+)`)/g;

/**
 * Lists the slots an `.astro` component accepts (issue #188): every `<slot>` in
 * its template, plus the names its frontmatter reads through `Astro.slots.render`
 * or `Astro.slots.has`. Slots have no TypeScript declaration, so this reads the
 * source text, in the order slots first appear.
 *
 * A slot's description is a comment starting with `@slot` directly before it,
 * the convention Vue's docgen uses: `{/* @slot The card body *\/}` or
 * `<!-- @slot The card body -->`. A slot whose name is an expression
 * (`name={…}`) can't be known without rendering, so it's skipped.
 */
export function readSlots(astroSource: string): AstroDocgenSlot[] {
  const { frontmatter, template } = splitFrontmatter(astroSource);
  const slots = new Map<string, AstroDocgenSlot>();
  const add = (name: string, description = '') => {
    const existing = slots.get(name);

    if (!existing) {
      slots.set(name, { name, description });
    } else if (!existing.description) {
      existing.description = description;
    }
  };

  let pendingDescription: { text: string; end: number } | undefined;

  for (const match of template.matchAll(COMMENT_OR_SLOT)) {
    const [whole, astroComment, htmlComment, slotAttributes] = match;

    if (slotAttributes === undefined) {
      const opener = astroComment === undefined ? '<!--' : '/*';
      const openerIndex = match.index + whole.indexOf(opener);
      const openerColumn = openerIndex - template.lastIndexOf('\n', openerIndex - 1) - 1;
      // A file checked out with CRLF line endings reads as if it had LF.
      const body = (astroComment ?? htmlComment).replace(/\r\n?/g, '\n');
      const text = readSlotDescription(body, {
        bodyColumn: openerColumn + opener.length,
        canHaveGutter: astroComment !== undefined
      });

      pendingDescription = text === undefined ? undefined : { text, end: match.index + whole.length };
      continue;
    }

    const describedHere =
      pendingDescription && !template.slice(pendingDescription.end, match.index).trim();
    const description = describedHere ? pendingDescription!.text : '';

    pendingDescription = undefined;

    const name = NAME_ATTRIBUTE.exec(slotAttributes);

    if (name?.[3]) {
      continue;
    }

    add(name ? (name[1] ?? name[2]) : 'default', description);
  }

  // Frontmatter calls come after the template's slots: a component that renders
  // a slot both ways keeps the template's description and position.
  for (const match of frontmatter.matchAll(SLOTS_API_CALL)) {
    add(match[1] ?? match[2] ?? match[3]);
  }

  return [...slots.values()];
}

/**
 * The description of an `@slot` comment, or `undefined` for any other comment.
 * Line breaks stay, so Markdown still sees paragraphs, lists and code.
 *
 * In a JSDoc comment each continuation line loses its gutter `*` and the space
 * after it, and keeps the rest of its indentation. A `/*` comment has a gutter
 * when every continuation line starts with a `*` and a space, and either a `*`
 * comes before `@slot` or the comment closes with `*\/` alone on its line, under
 * the stars. Otherwise a line's leading `*` is a Markdown bullet. A list in a
 * comment with a gutter, or one written like it, uses `-` bullets (the docs
 * say so: apps/website/src/content/docs/writing-stories/controls.md).
 *
 * Without a gutter, continuation lines lose the indentation of the lines that
 * continue the first paragraph, but no more than the column the description
 * starts in: the text after `@slot`, or the first line after it when `@slot` is
 * alone on its line. A line after a blank line doesn't count, so a code block
 * keeps its indentation. When the first paragraph is one line, a later line
 * indented to the description's column loses that much, and a line left of it
 * loses the indentation up to `@slot`'s column.
 *
 * The description never starts with whitespace, as the first line of a
 * Markdown description can't be a code block.
 */
function readSlotDescription(body: string, comment: { bodyColumn: number; canHaveGutter: boolean }) {
  const slotComment = body.match(SLOT_DESCRIPTION);

  if (!slotComment) {
    return undefined;
  }

  const [firstLine, ...rest] = slotComment[3].trimEnd().split('\n');
  const written = rest.filter((line) => line.trim());
  const closingLine = body.slice(body.lastIndexOf('\n') + 1);
  const opensWithStar = Boolean(slotComment[1] ?? slotComment[2]);
  const closesInGutter =
    comment.canHaveGutter &&
    !closingLine.trim() &&
    written.every((line) => line.indexOf('*') === closingLine.length);
  const hasStarGutter =
    written.length > 0 && written.every((line) => GUTTER_LINE.test(line)) && (opensWithStar || closesInGutter);

  let continuation: string[];

  if (hasStarGutter) {
    continuation = rest.map((line) => line.replace(GUTTER_LINE, ''));
  } else {
    const indentOf = (line: string) => line.match(/^[ \t]*/)![0].length;
    const columnOf = (index: number) => {
      const lineStart = body.lastIndexOf('\n', index - 1) + 1;

      return index - lineStart + (lineStart === 0 ? comment.bodyColumn : 0);
    };
    const tagIndex = body.indexOf('@slot');
    const descriptionColumn = firstLine
      ? columnOf(tagIndex + '@slot'.length + indentOf(body.slice(tagIndex + '@slot'.length)))
      : indentOf(written[0] ?? '');
    // The first paragraph runs from the `@slot` line to the first blank line.
    const firstBlank = rest.findIndex((line) => !line.trim());
    const paragraphLines = firstBlank === -1 ? rest : rest.slice(0, firstBlank);
    const sharedIndent = Math.min(descriptionColumn, ...paragraphLines.map(indentOf));
    const removedIndent = (lineIndent: number) => {
      if (paragraphLines.length || lineIndent >= descriptionColumn) {
        return Math.min(sharedIndent, lineIndent);
      }

      return Math.min(columnOf(tagIndex), lineIndent);
    };

    continuation = rest.map((line) => line.slice(removedIndent(indentOf(line))));
  }

  return [firstLine, ...continuation]
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\s+|\n+$/g, '');
}

function splitFrontmatter(source: string) {
  const closingFence = source.startsWith('---') ? findClosingFence(source) : -1;

  if (closingFence === -1) {
    return { frontmatter: '', template: source };
  }

  return { frontmatter: source.slice(3, closingFence), template: source.slice(closingFence + 3) };
}

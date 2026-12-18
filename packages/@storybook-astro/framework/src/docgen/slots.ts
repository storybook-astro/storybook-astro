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
// Only spaces follow `@slot` on its line, so an `@slot` alone on its line
// leaves the next line, gutter and all, to the continuation lines.
const SLOT_DESCRIPTION = /^\s*(\*)?\s*(\*)?\s*@slot\b[ \t]*([\s\S]*?)\s*$/;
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
      const text = readSlotDescription(body, openerColumn + opener.length + 1);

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
 * after it, and keeps the rest of its indentation. A comment is JSDoc when a
 * `*` comes before `@slot`, or when every continuation line starts with a `*`
 * in the column of the `*\/` that closes the comment on its own line. Without
 * a gutter, a line's leading `*` is a Markdown bullet. Then each continuation
 * line loses the indentation up to the comment's text column (`textColumn`,
 * where text after the opener and a space starts), or less when the lines are
 * all indented less, so deeper levels and code blocks keep their shape.
 */
function readSlotDescription(body: string, textColumn: number) {
  const slotComment = body.match(SLOT_DESCRIPTION);

  if (!slotComment) {
    return undefined;
  }

  const [firstLine, ...rest] = slotComment[3].split('\n');
  const written = rest.filter((line) => line.trim());
  const closingLine = body.slice(body.lastIndexOf('\n') + 1);
  const closesInGutter =
    body.includes('\n') &&
    !closingLine.trim() &&
    written.length > 0 &&
    written.every((line) => line.indexOf('*') === closingLine.length && !line.slice(0, closingLine.length).trim());
  const hasStarGutter = Boolean(slotComment[1] ?? slotComment[2]) || closesInGutter;

  let continuation: string[];

  if (hasStarGutter) {
    continuation = rest.map((line) => line.replace(/^[ \t]*\*(?: |$)/, ''));
  } else {
    const indent = Math.min(textColumn, ...written.map((line) => line.match(/^[ \t]*/)![0].length));

    continuation = rest.map((line) => line.slice(Math.min(indent, line.match(/^[ \t]*/)![0].length)));
  }

  return [firstLine, ...continuation]
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

function splitFrontmatter(source: string) {
  const closingFence = source.startsWith('---') ? findClosingFence(source) : -1;

  if (closingFence === -1) {
    return { frontmatter: '', template: source };
  }

  return { frontmatter: source.slice(3, closingFence), template: source.slice(closingFence + 3) };
}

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
const SLOT_DESCRIPTION = /^\s*(\*)?\s*(\*)?\s*@slot\b\s*([\s\S]*?)\s*$/;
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
      const slotComment = (astroComment ?? htmlComment).match(SLOT_DESCRIPTION);
      const text = slotComment ? unwrapLines(slotComment[3], Boolean(slotComment[1] ?? slotComment[2])) : undefined;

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
 * A description wrapped across lines, without the indentation its continuation
 * lines share. A JSDoc comment (a `*` before `@slot`) also loses each line's
 * gutter `*`; without one, a line's leading `*` is a Markdown bullet and stays.
 * Line breaks and deeper indentation stay, so Markdown still sees paragraphs,
 * lists, nested lists and indented code.
 */
function unwrapLines(text: string, hasStarGutter: boolean) {
  const [firstLine, ...rest] = text.split('\n');
  const continuation = hasStarGutter ? rest.map((line) => line.replace(/^\s*\*(?: |$)/, '')) : rest;
  const sharedIndent = Math.min(
    ...continuation.filter((line) => line.trim()).map((line) => line.match(/^\s*/)![0].length)
  );

  return [firstLine, ...continuation.map((line) => line.slice(sharedIndent))]
    .map((line) => line.trimEnd())
    .join('\n');
}

function splitFrontmatter(source: string) {
  const closingFence = source.startsWith('---') ? findClosingFence(source) : -1;

  if (closingFence === -1) {
    return { frontmatter: '', template: source };
  }

  return { frontmatter: source.slice(3, closingFence), template: source.slice(closingFence + 3) };
}

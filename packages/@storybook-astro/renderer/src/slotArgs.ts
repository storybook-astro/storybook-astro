// A story passes slot content as one nested arg, `args.slots`, and Storybook
// only gives top-level args a control. So each slot the docgen found also gets
// a top-level arg, `slot-<name>`, with a text control (issue #203). The prefix
// is very unlikely to collide with a prop name, and it keeps the key within
// the characters Storybook writes to the URL (#306), so a plain-text edit
// (ASCII letters, digits, spaces, `_`, `-`) survives a reload or a shared
// link. Storybook also checks the value, so an edit with HTML, punctuation or
// any other character, such as an accented letter, is still left out of the URL. Everything that reads a story's args folds
// these back into `slots` through `splitStoryArgs`.
//
// Kept free of virtual-module imports, so the framework's static prerender and
// testing runtime use the same fold as the canvas.

import type { Args, ArgsEnhancer, ArgTypes, ArgTypesEnhancer, Parameters, Renderer } from 'storybook/internal/types';

const SLOT_ARG_PREFIX = 'slot-';

/** The top-level arg that holds one slot's content. */
export function slotArgName(slot: string): string {
  return `${SLOT_ARG_PREFIX}${slot}`;
}

/**
 * Splits a story's args into component props and slot content. A per-slot arg
 * the reader edited in Controls wins over the same slot in `args.slots`.
 *
 * Pass `initialArgs` when `args` may have changed since the story loaded. A
 * per-slot arg still equal to its initial value is only the seeded copy of the
 * story's content, so `args.slots` wins instead, and a play function's
 * `updateArgs({ slots })`, a `slots.*` URL arg or the `slots` JSON editor still
 * show. A per-slot arg for a slot whose story content isn't text, such as a
 * component, is ignored too: its control is locked, but a stray value (an old
 * URL, say) must not replace the component with a string (#267). Without
 * `initialArgs`, every per-slot arg counts as an edit.
 */
export function splitStoryArgs(args: Args, initialArgs?: Args): { props: Args; slots: Args } {
  const props: Args = {};
  const slots: Args = isPlainObject(args.slots) ? { ...args.slots } : {};
  const storySlots = isPlainObject(initialArgs?.slots) ? initialArgs.slots : {};

  for (const [key, value] of Object.entries(args)) {
    if (key === 'slots') {
      continue;
    }

    if (key.startsWith(SLOT_ARG_PREFIX)) {
      const slot = key.slice(SLOT_ARG_PREFIX.length);
      const wasEdited = !initialArgs || value !== initialArgs[key];

      if (value !== undefined && wasEdited && !holdsNonText(storySlots, slot)) {
        slots[slot] = value;
      }
      continue;
    }

    props[key] = value;
  }

  return { props, slots };
}

/**
 * An `argTypesEnhancer`: a slot whose story content is a component, an array or
 * anything else that isn't text can't be edited as text, so its row keeps no
 * control.
 *
 * When the story fills at least one slot and the reader can edit every slot it
 * fills in the slot's own row, the inferred `slots` row is hidden too (#311): it only repeats
 * the per-slot rows, and a slot edited in one of those would override its JSON.
 * A slot without such a row, or `slots: {}`, keeps the `slots` row, since its
 * JSON editor is the only way to edit that content. The row also stays, without
 * the editor, for a component with a documented prop named `slots`, and when a
 * project sets `table: { disable: false }` on it.
 *
 * With the Docgen Server on, the preview never sees the component's docgen, so
 * an Astro story's slot rows aren't here yet. Each slot the story fills gets a
 * row from the preview instead: a text control, or a locked one for content
 * that isn't text (#267). The manager deep-merges these over the docgen
 * payload's rows, so the payload's description and type stay and the lock
 * wins. Without a payload row, this row is the slot's only control.
 */
export const lockNonTextSlotControls: ArgTypesEnhancer<Renderer> = (context) => {
  const initialSlots = context.initialArgs?.slots;
  const argTypes = { ...context.argTypes };

  if (!isPlainObject(initialSlots)) {
    return argTypes;
  }

  const slotNames = Object.keys(initialSlots);
  const addSlotRows = isDocgenServerOn() && isAstroStory(context);

  for (const slot of slotNames) {
    const key = slotArgName(slot);
    const isText = !holdsNonText(initialSlots, slot);

    if (!argTypes[key] && addSlotRows) {
      argTypes[key] = {
        name: slot,
        table: { category: 'slots' },
        control: isText ? { type: 'text' } : { disable: true }
      };
    } else if (argTypes[key] && !isText) {
      argTypes[key] = { ...argTypes[key], control: { disable: true } };
    }
  }

  const everySlotHasEditableRow = slotNames.every(
    (slot) =>
      !holdsNonText(initialSlots, slot) && isRowEditable(slotArgName(slot), argTypes, context.parameters)
  );

  if (slotNames.length > 0 && everySlotHasEditableRow) {
    // Storybook infers the row's type after this runs, so a type here is a
    // documented prop's.
    const isDocumentedProp = argTypes.slots?.type !== undefined;

    argTypes.slots = {
      ...argTypes.slots,
      control: { disable: true },
      table: { disable: !isDocumentedProp, ...argTypes.slots?.table }
    };
  }

  return argTypes;
};

/**
 * Whether the table shows a slot's row with its control. A project can turn off
 * either one, make the row conditional or filter it out. A row without a
 * `control` gets one from the docgen, which with the Docgen Server on only the
 * manager sees.
 */
function isRowEditable(key: string, argTypes: ArgTypes, parameters: Parameters | undefined): boolean {
  const row = argTypes[key];
  const control = row?.control as { disable?: boolean } | undefined;

  if (!row || row.if || row.table?.disable || control?.disable) {
    return false;
  }

  const name = row.name ?? key;

  // The filters of the Controls panel, and of the two Docs blocks.
  const filters = [parameters?.controls, parameters?.docs?.controls, parameters?.docs?.argTypes];

  return filters.every(
    (filter) =>
      (!filter?.include || matchesRowFilter(name, filter.include)) &&
      (!filter?.exclude || !matchesRowFilter(name, filter.exclude))
  );
}

/** As Storybook's `filterArgTypes` does, importing which would load its preview API on the server. */
function matchesRowFilter(name: string, filter: string[] | string | RegExp): boolean {
  return Array.isArray(filter) ? filter.includes(name) : name.match(filter) !== null;
}

/**
 * An `argsEnhancer`: starts each slot's control at the story's own content, so
 * the Controls panel shows what the canvas shows.
 */
export const seedSlotArgs: ArgsEnhancer<Renderer> = (context) => {
  const storySlots = isPlainObject(context.initialArgs?.slots) ? context.initialArgs.slots : {};
  const seeded: Args = {};

  for (const [slot, content] of Object.entries(storySlots)) {
    const key = slotArgName(slot);

    if (context.argTypes[key] && typeof content === 'string' && context.initialArgs?.[key] === undefined) {
      seeded[key] = content;
    }
  }

  return seeded;
};

/**
 * With the Docgen Server on, the preview never sees the component's docgen: its
 * `slot-<name>` rows reach the manager from the docgen payload, and the
 * manager's `mergeServiceArgTypes` deep-merges the argTypes the preview
 * prepared over them (#267). So `lockNonTextSlotControls` adds a row for every
 * slot the story fills, and `seedSlotArgs` seeds from those rows.
 * Storybook 10 reads `experimentalDocgenServer`; Storybook 11 renamed it to
 * `docgenServer`.
 */
export function isDocgenServerOn(): boolean {
  const features = (globalThis as { FEATURES?: Record<string, unknown> }).FEATURES;

  return Boolean(features?.experimentalDocgenServer || features?.docgenServer);
}

/** Whether a slot's content in `slots` is something other than text, such as a component. */
export function holdsNonText(slots: Args, slot: string): boolean {
  return slots[slot] !== undefined && typeof slots[slot] !== 'string';
}

/**
 * Only an Astro story folds per-slot args back into `slots`. A story delegated
 * to a framework renderer would get the seeded arg as an unknown prop.
 * `parameters.renderer` defaults to `'astro'`, so only another value delegates.
 */
function isAstroStory(context: { component?: unknown; parameters?: { renderer?: unknown } }): boolean {
  const component = context.component as { isAstroComponentFactory?: boolean } | undefined;
  const renderer = context.parameters?.renderer;

  return Boolean(component?.isAstroComponentFactory) && (!renderer || renderer === 'astro');
}

export function isPlainObject(value: unknown): value is Args {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

import type { Args, ArgsEnhancer, ArgTypes, ArgTypesEnhancer, InputType, Parameters, Renderer } from 'storybook/internal/types';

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
 * An `argTypesEnhancer` for Astro stories, the only ones whose per-slot args
 * are folded back into `slots`. A slot whose story content is a component, an
 * array or anything else that isn't text can't be edited as text, so its row
 * keeps no control.
 *
 * The inferred `slots` row holds all of `args.slots`, with a JSON editor. When
 * the story fills at least one slot:
 * - The JSON editor is locked if every filled slot has its own text control
 *   somewhere, since an edit in that control would override the JSON.
 * - The row is hidden too (#311) if those controls show everywhere, since it
 *   then only repeats them. A row with content of its own stays, such as a
 *   documented prop named `slots` or a description the project wrote, and so
 *   does one a project sets `table: { disable: false }` on.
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

  if (!isPlainObject(initialSlots) || !isAstroStory(context)) {
    return argTypes;
  }

  const slotNames = Object.keys(initialSlots);

  for (const slot of slotNames) {
    const key = slotArgName(slot);
    const isText = !holdsNonText(initialSlots, slot);

    if (!argTypes[key] && isDocgenServerOn()) {
      argTypes[key] = {
        name: slot,
        table: { category: 'slots' },
        control: isText ? { type: 'text' } : { disable: true }
      };
    } else if (argTypes[key] && !isText) {
      argTypes[key] = { ...argTypes[key], control: { disable: true } };
    } else if (argTypes[key] && !isControlOff(argTypes[key]) && !hasInput(argTypes[key])) {
      // A row the project wrote without saying which control to use, for a slot
      // whose docgen row isn't here: the docgen missed it, or only the manager
      // sees it.
      argTypes[key] = { ...argTypes[key], control: { ...(argTypes[key].control as object | undefined), type: 'text' } };
    }
  }

  const everySlot = (hasControl: typeof hasControlSomewhere) =>
    slotNames.length > 0 &&
    slotNames.every(
      (slot) => !holdsNonText(initialSlots, slot) && hasControl(slotArgName(slot), argTypes, context.parameters)
    );

  if (everySlot(hasControlSomewhere)) {
    const hideRow = everySlot(hasControlEverywhere) && !hasOwnContent(argTypes.slots);

    argTypes.slots = { ...argTypes.slots, control: { disable: true } };

    if (hideRow) {
      argTypes.slots.table = { disable: true, ...argTypes.slots.table };
    }
  }

  return argTypes;
};

type RowFilter = { include?: string[] | string | RegExp; exclude?: string[] | string | RegExp };

/**
 * Whether the `slots` row says more than Storybook's inferred one: it documents
 * a prop, or the project wrote a description, name, category and so on.
 * Storybook adds the inferred type after this runs, and names every row the
 * project writes after its key.
 */
function hasOwnContent(row: InputType | undefined): boolean {
  const { name = 'slots', control: _control, table, ...rest } = row ?? {};
  const { disable: _disable, ...tableRest } = table ?? {};

  return name !== 'slots' || [...Object.values(rest), ...Object.values(tableRest)].some((value) => value !== undefined);
}

function isControlOff(row: InputType): boolean {
  return Boolean((row.control as { disable?: boolean } | undefined)?.disable);
}

/**
 * Whether Storybook shows an input for a row: its control names one, or
 * Storybook infers one from the row's type after this runs. It infers none for
 * functions and symbols.
 */
function hasInput(row: InputType): boolean {
  const control = row.control as { type?: string } | undefined;
  const type = row.type as { name: string } | undefined;

  return Boolean(control?.type || (type && type.name !== 'function' && type.name !== 'symbol'));
}

/**
 * Whether a text slot's row shows with its control in at least one place. By now
 * every such row has an input unless its control is off. `parameters.controls`
 * filters the rows of the Controls panel and of the Docs blocks, which then
 * apply their own filters to what's left.
 */
function hasControlSomewhere(key: string, argTypes: ArgTypes, parameters: Parameters | undefined): boolean {
  const row = argTypes[key];

  return (
    Boolean(row) &&
    !row.table?.disable &&
    !isControlOff(row) &&
    passesRowFilter(row.name ?? key, parameters?.controls)
  );
}

/** Whether a row with a control shows at all times, in the Controls panel and in both Docs blocks. */
function hasControlEverywhere(key: string, argTypes: ArgTypes, parameters: Parameters | undefined): boolean {
  const name = argTypes[key]?.name ?? key;

  return (
    hasControlSomewhere(key, argTypes, parameters) &&
    !argTypes[key].if &&
    passesRowFilter(name, parameters?.docs?.controls) &&
    passesRowFilter(name, parameters?.docs?.argTypes)
  );
}

/** As Storybook's `filterArgTypes` does, importing which would load its preview API on the server. */
function passesRowFilter(name: string, filter: RowFilter | null | undefined): boolean {
  // A project can clear an inherited filter with `null`.
  const { include, exclude } = filter ?? {};
  const matches = (names: string[] | string | RegExp) =>
    Array.isArray(names) ? names.includes(name) : name.match(names) !== null;

  return (!include || matches(include)) && (!exclude || !matches(exclude));
}

/**
 * An `argsEnhancer`: starts each slot's control at the story's own content, so
 * the Controls panel shows what the canvas shows.
 */
export const seedSlotArgs: ArgsEnhancer<Renderer> = (context) => {
  const storySlots = isPlainObject(context.initialArgs?.slots) ? context.initialArgs.slots : {};
  const seeded: Args = {};

  if (!isAstroStory(context)) {
    return seeded;
  }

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

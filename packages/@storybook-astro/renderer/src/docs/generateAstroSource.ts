/**
 * Turns a story's component and args into the Astro source a user would paste
 * into a `.astro` file — a frontmatter block with the import, then the tag.
 *
 * Pure by design (docs/specs/code-panel-source.md#design-decisions, Decision 2):
 * the source decorator is a thin shell around this, so every serialization rule
 * is unit-testable without Storybook or a browser. It runs in the preview
 * iframe, so there is no `node:path` here either — the relative import path is
 * derived with plain string work.
 *
 * On Storybook 11 the story docs provider also sends the snippet as a template
 * (`generateAstroTemplate`), which Storybook fills with the args a control
 * changed through `printAstroHole` (issue #444). Both print values with the
 * same functions, but the template keeps the layout the story's own args
 * chose: an object a control gives to a prop on a one-line tag stays on that
 * line, a prop the story didn't set prints after the others, and a prop whose
 * first value can't be printed gets no frontmatter `const`. So a filled
 * snippet can differ in layout from one generated from scratch for those args.
 */

import { holdsNonText, isPlainObject, slotArgName, splitStoryArgs } from '../slotArgs.ts';

/** Values Storybook can put in `args`. Narrowed as we serialize. */
type ArgValue = unknown;

export type AstroSourceOptions = {
  /** Import specifier for the frontmatter. Omitted entirely when absent. */
  importPath?: string;
  /** Width at which a tag switches to one-attribute-per-line. */
  printWidth?: number;
  /**
   * Where object and array props go: a frontmatter `const` the attribute
   * refers to (the default), or written out in the attribute itself
   * (issue #190).
   */
  objectProps?: 'frontmatter' | 'inline';
  /** The story's initial args, so an unedited `slot-<name>` arg defers to `args.slots`. */
  initialArgs?: Record<string, ArgValue>;
  /**
   * Args whose control value isn't what the component gets, such as one with
   * an argTypes `mapping`, or that decide whether another arg reaches it (an
   * argTypes `if`). Storybook fills a template with the control values, so a
   * template can't follow a change to these. Only `generateAstroTemplate`
   * reads it.
   */
  unfollowableArgs?: string[];
};

const DEFAULT_PRINT_WIDTH = 80;

/**
 * Picks the component name, preferring what the docgen extractor found, then
 * the file it came from, then the story title
 * (docs/specs/code-panel-source.md#design-decisions, Decision 5).
 */
export function resolveComponentName(input: {
  displayName?: string;
  moduleId?: string;
  title?: string;
}): string {
  if (input.displayName) {
    return input.displayName;
  }

  const fromModule = basenameWithoutAstro(input.moduleId);

  if (fromModule) {
    return fromModule;
  }

  const titleSegments = (input.title ?? '').split('/').filter(Boolean);

  return titleSegments[titleSegments.length - 1] || 'Component';
}

/**
 * The import line for the frontmatter.
 *
 * Deliberately always a sibling import rather than a path derived from the
 * story's location. Storybook reports `parameters.fileName` relative to the
 * project root (`./src/components/Card.stories.jsx`) while the stub's
 * `moduleId` is absolute, so the two cannot be compared — and for a component
 * imported from another package there is no relative path worth showing
 * anyway. The snippet is a usage sample, so a plausible sibling import reads
 * better than a 200-character absolute path.
 */
export function resolveImportPath(
  moduleId: string | undefined,
  componentName: string
): string {
  return `./${basenameWithoutAstro(moduleId) || componentName}.astro`;
}

export function generateAstroSource(
  componentName: string,
  args: Record<string, ArgValue> = {},
  options: AstroSourceOptions = {}
): string {
  return snippetTemplate(componentName, args, options)
    .map((segment) => (typeof segment === 'string' ? segment : segment.text))
    .join('');
}

/**
 * A place an arg prints in a snippet. On Storybook 11 the story docs provider
 * sends the snippet as a template of code and these holes, and Storybook fills
 * the holes of the args a control changed with `printAstroHole`, so the Code
 * panel, Show code and the `Source` block follow Controls (issue #444). A hole
 * travels in the story docs as JSON, so it holds only plain data.
 *
 * `attr` and `const` read one arg. `attrs` and `children` are spread holes:
 * Storybook passes them every arg a control set. `unfollowable` and `slotsArg`
 * print nothing: they stop the fill, so Storybook shows the snippet as written
 * with a warning, where a filled snippet would show what the canvas doesn't.
 */
export type AstroHole =
  /** An arg the template can't follow (`unfollowableArgs`): any change to it stops the fill. */
  | { kind: 'unfollowable'; arg: string }
  /**
   * The `slots` arg of a story that sets it. Unsetting it stops the fill: the
   * `children` hole only gets the args that are set, so it would keep the
   * story's slot content, which the canvas no longer shows.
   */
  | { kind: 'slotsArg'; arg: 'slots' }
  /**
   * A prop's attribute, with the `const` an object value refers to in the
   * frontmatter. `breakTag` says whether the tag puts each attribute on its
   * own line, which decides how an object written out in the attribute is
   * indented.
   */
  | { kind: 'attr'; arg: string; constName?: string; objectProps?: 'inline'; breakTag: boolean }
  /** The frontmatter `const` an object prop's attribute refers to. */
  | { kind: 'const'; arg: string; constName: string }
  /** Props a control set that the story's args don't have, after the tag's other attributes. */
  | { kind: 'attrs'; spread: true; except: string[]; separator: string; objectProps?: 'inline' }
  /**
   * The end of the tag and its children. `slots` holds the story's slot
   * content as the snippet prints it, so a slot a control didn't change keeps
   * it, and an empty slot as `''`, so one a control fills prints in the
   * story's slot order. `nonTextSlots` names the slots whose story content isn't text, such as
   * a component, which a `slot-<name>` arg doesn't replace (#267).
   */
  | {
      kind: 'children';
      spread: true;
      component: string;
      slots: Record<string, string>;
      nonTextSlots: string[];
      breakTag: boolean;
    };

/** A hole and what the snippet prints there, with the whitespace before it as `space`. */
export type AstroTemplateHole = AstroHole & { text: string; space?: string };

/** A snippet split into code and holes. Joining every segment, holes by their `text`, gives the snippet. */
export type AstroSnippetTemplate = Array<string | AstroTemplateHole>;

/**
 * The snippet `generateAstroSource` prints, as a template: the code, with a
 * hole wherever an arg prints. The tag's layout (one line or one attribute
 * per line) is decided here, from the story's args, and a changed value
 * prints into it.
 *
 * A template always imports its component. Each frontmatter `const` prints
 * its own blank line after the import, so clearing one leaves the others as a
 * fresh snippet prints them; without the import, clearing every `const` would
 * leave an empty frontmatter a fresh snippet doesn't have.
 */
export function generateAstroTemplate(
  componentName: string,
  args: Record<string, ArgValue>,
  options: AstroSourceOptions & { importPath: string }
): AstroSnippetTemplate {
  return snippetTemplate(componentName, args, options);
}

function snippetTemplate(
  componentName: string,
  args: Record<string, ArgValue>,
  options: AstroSourceOptions
): AstroSnippetTemplate {
  try {
    return buildSnippetTemplate(componentName, args, options);
  } catch (error) {
    // A getter or `toJSON` that throws: callers log or skip the arg's own error.
    throw error instanceof ArgReadError ? error.cause : error;
  }
}

function buildSnippetTemplate(
  componentName: string,
  args: Record<string, ArgValue>,
  options: AstroSourceOptions
): AstroSnippetTemplate {
  const printWidth = options.printWidth ?? DEFAULT_PRINT_WIDTH;
  const objectProps = options.objectProps === 'inline' ? 'inline' : undefined;
  const { props, slots } = splitStoryArgs(args, options.initialArgs);
  const consts: Array<{ arg: string; constName: string; line: string }> = [];
  const attributes: Array<{ arg: string; constName?: string; text: string | null }> = [];

  // Alphabetical so a snippet doesn't reshuffle when Storybook happens to
  // enumerate args in a different order.
  for (const name of Object.keys(props).sort()) {
    const value = applyToJSON(props[name], '');
    // By default objects and arrays become a frontmatter `const` the
    // attribute refers to, which keeps the tag short. It's the shape Vue's
    // script-setup snippets use.
    const constName =
      objectProps !== 'inline' && isHoisted(value)
        ? uniqueConstName(name, componentName, consts)
        : undefined;

    try {
      // An attribute that spans lines always breaks the tag (below), so it
      // sits on its own line.
      const text = printAttribute(name, value, { constName, objectProps, onOwnLine: true });

      if (constName) {
        consts.push({ arg: name, constName, line: printConst(constName, value) });
      }
      attributes.push({ arg: name, constName, text });
    } catch (error) {
      // A value a snippet can't express is left out rather than allowed to
      // break Show code for the whole story (issue #273).
      if (!(error instanceof UnserializableValue)) {
        throw error;
      }
      attributes.push({ arg: name, text: null });
    }
  }

  const printed = attributes.flatMap(({ text }) => (text === null ? [] : [text]));
  const slotText = printSlots(slots);
  const children = childrenOf(slotText);
  const inline = printed.length > 0 ? ` ${printed.join(' ')}` : '';
  const oneLine = children.length > 0 ? `<${componentName}${inline}>` : `<${componentName}${inline} />`;
  // An attribute that spans lines (an inline object, a multi-line string)
  // breaks the tag too.
  const breakTag =
    printed.length > 0 &&
    (printed.some((attribute) => attribute.includes('\n')) || oneLine.length > printWidth);
  const separator = breakTag ? '\n  ' : ' ';
  const template: AstroSnippetTemplate = [];

  if (options.importPath || consts.length > 0) {
    template.push(
      options.importPath ? `---\nimport ${componentName} from '${options.importPath}';` : '---\n'
    );
    consts.forEach(({ arg, constName, line }, index) => {
      // A blank line separates each const from the import or the const before
      // it, so the consts a control clears take their blank lines with them.
      const space = index > 0 || options.importPath ? '\n\n' : '';

      template.push({ kind: 'const', arg, constName, text: space + line, ...(space && { space }) });
    });
    template.push('\n---\n');
  }

  for (const arg of options.unfollowableArgs ?? []) {
    template.push({ kind: 'unfollowable', arg, text: '' });
  }

  if (options.initialArgs?.slots !== undefined) {
    template.push({ kind: 'slotsArg', arg: 'slots', text: '' });
  }

  template.push(`<${componentName}`);

  // Every prop gets a hole, also one the snippet leaves out, so a value a
  // control gives it prints in its alphabetical place.
  for (const { arg, constName, text } of attributes) {
    template.push({
      kind: 'attr',
      arg,
      ...(constName && { constName }),
      ...(objectProps && { objectProps }),
      breakTag,
      text: text === null ? '' : separator + text,
      space: separator
    });
  }

  template.push(
    {
      kind: 'attrs',
      spread: true,
      except: attributes.map(({ arg }) => arg),
      separator,
      ...(objectProps && { objectProps }),
      text: ''
    },
    {
      kind: 'children',
      spread: true,
      component: componentName,
      slots: slotText,
      nonTextSlots: nonTextSlotsOf(options.initialArgs),
      breakTag,
      text: printTagEnd(componentName, children, breakTag)
    }
  );

  return mergeAdjacentCode(template);
}

/**
 * Prints the value a control gave an arg for its hole, as `generateAstroSource`
 * prints it there. Registered with Storybook as the renderer's `PrintHole` by
 * `registerPrintHole.ts`. `value` is the arg's value for an `attr` or `const`
 * hole, and every arg a control set for a spread hole.
 *
 * Throws `UnprintableArgError` for a value no literal can stand for, such as
 * an object that refers to itself; Storybook then shows the snippet as written
 * in the stories file, with a warning naming the arg.
 */
export function printAstroHole(hole: AstroHole, value: unknown): string {
  switch (hole.kind) {
    case 'attr':
      return (
        printableAs(hole.arg, () =>
          printAttribute(hole.arg, applyToJSON(value, ''), { ...hole, onOwnLine: hole.breakTag })
        ) ?? ''
      );
    case 'const':
      return printableAs(hole.arg, () => printConst(hole.constName, applyToJSON(value, '')));
    case 'unfollowable':
      throw new UnprintableArgError(hole.arg);
    case 'slotsArg':
      if (value === undefined) {
        throw new UnprintableArgError('slots');
      }

      // A `slots` a control set prints through the `children` hole.
      return '';
    case 'attrs': {
      // Splitting copies `slots`, whose content can throw too.
      const { props } = printableAs('slots', () =>
        readArg(() => splitStoryArgs(value as Record<string, ArgValue>))
      );

      return Object.keys(props)
        .filter((name) => !hole.except.includes(name))
        .sort()
        .map((name) => {
          const attribute = printableAs(name, () =>
            printAttribute(name, applyToJSON(props[name], ''), {
              objectProps: hole.objectProps,
              onOwnLine: hole.separator.includes('\n')
            })
          );

          return attribute === null ? '' : hole.separator + attribute;
        })
        .join('');
    }
    case 'children':
      return printableAs('slots', () => {
        const changed = value as Record<string, ArgValue>;
        // Every slot arg passed here was edited, so each one wins over
        // `slots`, except one for a slot that holds a component: its control
        // is locked, so the value is a stray one (an old URL, say), which the
        // canvas ignores too (#267).
        const lockedSlotArgs = hole.nonTextSlots.map(slotArgName);
        const edits = Object.fromEntries(
          Object.entries(changed).filter(([name]) => !lockedSlotArgs.includes(name))
        );
        const slots = readArg(
          () =>
            splitStoryArgs({
              ...edits,
              slots: Object.hasOwn(changed, 'slots') ? changed.slots : hole.slots
            }).slots
        );

        return printTagEnd(hole.component, childrenOf(readArg(() => printSlots(slots))), hole.breakTag);
      });
    default:
      throw new Error(`Unknown hole kind \`${String((hole as { kind?: unknown }).kind)}\``);
  }
}

/**
 * Thrown by `printAstroHole` for an arg value the snippet can't show.
 * Storybook recognizes it by its name, so this copy works as its own does.
 */
export class UnprintableArgError extends Error {
  override readonly name = 'UnprintableArgError';

  constructor(readonly argName: string) {
    super(`The snippet cannot show the current value of the \`${argName}\` arg.`);
  }
}

/**
 * Runs `print`, turning a value it can't print into an `UnprintableArgError`
 * for `argName`: a cycle, or a `toJSON` or getter that throws. Storybook then
 * shows the snippet as written with a warning naming the arg, instead of
 * failing the fill (issue #273 guards the browser snippet the same way). Any
 * other error is a bug here, and is thrown as it is.
 */
function printableAs<T>(argName: string, print: () => T): T {
  try {
    return print();
  } catch (error) {
    if (error instanceof UnserializableValue || error instanceof ArgReadError) {
      throw new UnprintableArgError(argName);
    }

    throw error;
  }
}

/** An error thrown by the arg's value itself while it was read: a getter, `toJSON` or `toISOString`. */
class ArgReadError extends Error {}

/** Runs `read`, which reads an arg's value, and marks what it throws as the value's error. */
function readArg<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw error instanceof UnserializableValue ? error : new ArgReadError(undefined, { cause: error });
  }
}

/**
 * The attribute for a prop's value, after `applyToJSON`, or `null` when the
 * snippet leaves it out. An object refers to `constName` when it has one,
 * unless `objectProps` is `'inline'`; otherwise it's written out in the
 * attribute, indented one level past the attribute when `onOwnLine` says the
 * attribute starts its own line. Throws `UnserializableValue` for a value no
 * literal can stand for.
 */
function printAttribute(
  name: string,
  value: ArgValue,
  {
    constName,
    objectProps,
    onOwnLine
  }: { constName?: string; objectProps?: 'inline'; onOwnLine: boolean }
): string | null {
  // An absent or empty value is what the component would get by default, so
  // showing it is noise. Functions and Symbols have no Astro template
  // representation.
  if (
    value === undefined ||
    value === null ||
    value === '' ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  ) {
    return null;
  }

  if (value === true) {
    return name;
  }

  if (typeof value === 'string') {
    return `${name}=${quoteString(value)}`;
  }

  const literal = printLiteral(value, '', []);

  if (!isHoisted(value)) {
    return `${name}={${literal}}`;
  }

  if (constName && objectProps !== 'inline') {
    return `${name}={${constName}}`;
  }

  // A control can give an object to a prop on a one-line tag, which a fresh
  // snippet would have broken. There the literal stays at column 0, so it
  // closes at the start of a line, as the tag opened.
  return `${name}={${onOwnLine ? literal.replaceAll('\n', '\n  ') : literal}}`;
}

/** The frontmatter `const` for an object prop, or nothing once the value isn't an object. */
function printConst(constName: string, value: ArgValue): string {
  return isHoisted(value) ? `const ${constName} = ${printLiteral(value, '', [])};` : '';
}

/** Objects and arrays, which go into the frontmatter by default. A Date is written in its attribute. */
function isHoisted(value: ArgValue): value is object {
  return typeof value === 'object' && value !== null && !(value instanceof Date);
}

/** Thrown for a value no JavaScript literal can stand for. */
class UnserializableValue extends Error {}

/**
 * Writes a value as a JavaScript literal, laid out like
 * `JSON.stringify(value, null, 2)` but keeping these types JSON loses (issue
 * #273): a Date stays a `new Date(...)`, a BigInt keeps its `n`, and `NaN`,
 * `Infinity` and `undefined` array entries stay themselves instead of becoming
 * `null`. Object members that are `undefined`, functions or Symbols are left
 * out, as JSON leaves them out. A function or Symbol array entry is written as
 * `undefined`, so the entries after it keep their positions. Other built-ins
 * such as `Map`, `Set` and `RegExp` still print as `{}`, as JSON prints them.
 *
 * An object's own toJSON isn't called here: the caller calls it first with
 * `applyToJSON`, once per value, as JSON.stringify does.
 *
 * `ancestors` holds the objects being printed above this one, so a cycle is
 * caught. Throws `UnserializableValue` for a cycle.
 */
function printLiteral(value: ArgValue, indent: string, ancestors: object[]): string {
  if (value === null) {
    return 'null';
  }

  if (value === undefined) {
    return 'undefined';
  }

  if (typeof value === 'string') {
    return JSON.stringify(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (typeof value === 'bigint') {
    return `${value}n`;
  }

  if (typeof value !== 'object') {
    throw new UnserializableValue();
  }

  // A Number, String or Boolean wrapper prints as the value it wraps, as JSON
  // unwraps it.
  if (value instanceof Number || value instanceof String || value instanceof Boolean) {
    return printLiteral(readArg(() => value.valueOf()), indent, ancestors);
  }

  if (value instanceof Date) {
    const time = value.getTime();

    return Number.isNaN(time)
      ? 'new Date(NaN)'
      : `new Date(${JSON.stringify(readArg(() => value.toISOString()))})`;
  }

  if (ancestors.includes(value)) {
    throw new UnserializableValue();
  }

  const inside = [...ancestors, value];
  const innerIndent = `${indent}  `;

  if (Array.isArray(value)) {
    // Entries are read by index, as JSON reads them, so a hole is undefined
    // and entries keep their positions. A function or Symbol entry has no
    // literal, so it's written as undefined for the same reason.
    const entries = Array.from({ length: value.length }, (_, index) => {
      const entry = applyToJSON(readArg(() => value[index]), String(index));

      return typeof entry === 'function' || typeof entry === 'symbol'
        ? 'undefined'
        : printLiteral(entry, innerIndent, inside);
    });

    return entries.length === 0
      ? '[]'
      : `[\n${entries.map((entry) => innerIndent + entry).join(',\n')}\n${indent}]`;
  }

  const members = readArg(() => Object.entries(value))
    .map(([key, member]): [string, ArgValue] => [key, applyToJSON(member, key)])
    .filter(
      ([, member]) =>
        member !== undefined && typeof member !== 'function' && typeof member !== 'symbol'
    )
    .map(([key, member]) => `${innerIndent}${printKey(key)}: ${printLiteral(member, innerIndent, inside)}`);

  return members.length === 0 ? '{}' : `{\n${members.join(',\n')}\n${indent}}`;
}

/**
 * An object that says how it serializes (a URL, say) is shown that way, as
 * JSON.stringify would show it: toJSON is called once, with the value's key
 * ('' at the top level), before the value is filtered or printed, and never
 * on what it returns. A Date keeps its own `new Date(...)` form instead.
 */
function applyToJSON(value: ArgValue, key: string): ArgValue {
  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value;
  }

  return readArg(() => {
    const toJSON = (value as { toJSON?: unknown }).toJSON;

    return typeof toJSON === 'function' ? toJSON.call(value, key) : value;
  });
}

/**
 * A key is quoted only where JavaScript needs it. `__proto__` is written as a
 * computed key, since in a literal both `__proto__:` and `"__proto__":` set the
 * object's prototype instead of adding a key.
 */
function printKey(key: string): string {
  if (key === '__proto__') {
    return '["__proto__"]';
  }

  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

/**
 * Astro attributes are JSX-like, so a plain string needs quoting that survives
 * whatever the value contains: double quotes normally, single when the value
 * has a double quote, and an expression with a template literal when it has
 * both or spans lines.
 */
function quoteString(value: string): string {
  const hasDouble = value.includes('"');
  const hasSingle = value.includes("'");

  if (value.includes('\n') || (hasDouble && hasSingle)) {
    const escaped = value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

    return `{\`${escaped}\`}`;
  }

  return hasDouble ? `'${value}'` : `"${value}"`;
}

/** The slots whose content in the story's args isn't text, such as a component. */
function nonTextSlotsOf(initialArgs: Record<string, ArgValue> | undefined): string[] {
  const slots = isPlainObject(initialArgs?.slots) ? initialArgs.slots : {};

  return Object.keys(slots).filter((slot) => holdsNonText(slots, slot));
}

/**
 * Each slot's content as the snippet prints it, in the story's order. An empty
 * slot keeps its place as `''`, so the `children` hole fills a slot a control
 * gives content where a fresh snippet prints it; `childrenOf` leaves it out.
 */
function printSlots(slots: ArgValue): Record<string, string> {
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(slots as Record<string, ArgValue>).map(([slotName, content]) => [
      slotName,
      slotContentToString(content) ?? ''
    ])
  );
}

function childrenOf(slots: Record<string, string>): string[] {
  return Object.entries(slots)
    .filter(([, text]) => text !== '')
    .map(([slotName, text]) =>
      slotName === 'default' ? text : `<Fragment slot="${slotName}">${text}</Fragment>`
    );
}

/**
 * Slot content is normally an HTML string. A component reference or descriptor
 * has no faithful template form, so it is shown as a comment rather than
 * silently dropped — the reader can see something is there.
 */
function slotContentToString(content: ArgValue): string | null {
  if (typeof content === 'string') {
    return content.trim() || null;
  }

  if (Array.isArray(content)) {
    const parts = content.map(slotContentToString).filter(Boolean);

    return parts.length > 0 ? parts.join('\n') : null;
  }

  if (content === undefined || content === null) {
    return null;
  }

  return '<!-- component slot content -->';
}

/** What follows the tag's attributes: ` />`, or `>`, the children and the closing tag. */
function printTagEnd(name: string, children: string[], breakTag: boolean): string {
  if (children.length === 0) {
    return breakTag ? '\n/>' : ' />';
  }

  return `${breakTag ? '\n>' : '>'}\n${indent(children.flatMap((child) => child.split('\n')))}\n</${name}>`;
}

function mergeAdjacentCode(template: AstroSnippetTemplate): AstroSnippetTemplate {
  const merged: AstroSnippetTemplate = [];

  for (const segment of template) {
    const previous = merged[merged.length - 1];

    if (typeof segment === 'string' && typeof previous === 'string') {
      merged[merged.length - 1] = previous + segment;
    } else if (segment !== '') {
      merged.push(segment);
    }
  }

  return merged;
}

/** Words a module can't declare a `const` with (frontmatter is module code, so strict mode). */
const RESERVED_WORDS = new Set([
  'arguments', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'debugger', 'default', 'delete', 'do', 'else', 'enum', 'eval', 'export',
  'extends', 'false', 'finally', 'for', 'function', 'if', 'implements', 'import',
  'in', 'instanceof', 'interface', 'let', 'new', 'null', 'package', 'private',
  'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw',
  'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield'
]);

function uniqueConstName(
  propName: string,
  componentName: string,
  consts: Array<{ constName: string }>
): string {
  const base = propName.replace(/[^A-Za-z0-9_$]/g, '') || 'value';
  // `const class = …` doesn't parse, so a reserved word gets a prefix too, as
  // do `Astro` and the `$$` names the Astro compiler declares in the module.
  const safe =
    /^[A-Za-z_$]/.test(base) && !RESERVED_WORDS.has(base) && base !== 'Astro' && !base.startsWith('$$')
      ? base
      : `_${base}`;
  const taken = (candidate: string) =>
    candidate === componentName || consts.some(({ constName }) => constName === candidate);

  if (!taken(safe)) {
    return safe;
  }

  let suffix = 2;

  while (taken(`${safe}${suffix}`)) {
    suffix += 1;
  }

  return `${safe}${suffix}`;
}

function indent(lines: string[]): string {
  return lines.map((line) => `  ${line}`).join('\n');
}

function posixSegments(path: string): string[] {
  return path.replace(/\\/g, '/').split('/').filter(Boolean);
}

function basenameWithoutAstro(path: string | undefined): string {
  if (!path) {
    return '';
  }

  const last = posixSegments(path).pop() ?? '';

  return last.replace(/\.astro$/, '');
}

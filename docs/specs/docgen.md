# JSDoc and Props Extraction for Astro Components

## Problem Statement

Storybook autodocs renders an empty description and an empty props table for every `.astro` story. Authors have to restate the entire component API in the story file — every prop's description, type summary and default — and repeat the component description in `parameters.docs.description.component`. React, Vue, Preact, Svelte and Angular all derive this from source; Astro is the only framework in our matrix that does not.

The goal is that this component:

```astro
---
/**
 * A simple content card with optional highlight styling.
 */
interface Props {
  /** Card heading text. */
  title?: string;
  /** Applies a highlighted visual style. */
  highlight?: boolean;
}

const { title = 'Default title', highlight = false } = Astro.props;
---
```

produces a populated description and props table — with defaults, types and per-prop descriptions — from a story file that declares nothing but `component`.

**Reference**: [Issue #163 — Automatic Documentation Extraction from JSDoc](https://github.com/storybook-astro/storybook-astro/issues/163), reported downstream as [#110](https://github.com/storybook-astro/storybook-astro/issues/110).

## Current State

### How docgen reaches Storybook's UI

Storybook 10 has two mechanisms, and they are not alternatives so much as successive generations.

The **legacy path** is stable since Storybook 6 and works on every 10.x release. A build-time tool attaches `__docgenInfo` to the component object; the renderer registers `parameters.docs.extractArgTypes` and `parameters.docs.extractComponentDescription`, plus `enhanceArgTypes` in `argTypesEnhancers`. `enhanceArgTypes` calls `extractArgTypes(component)` during story preparation and merges the result under the author's own `argTypes`.

The **Docgen Server** ([RFC](https://github.com/storybookjs/storybook/discussions/35333)) arrived in 10.5 behind `features.experimentalDocgenServer`. Extraction moves into a long-lived Node worker thread owned by core. A framework contributes a serializable `DocgenProviderDescriptor` — a module specifier, not a closure, since it has to cross a worker boundary — through the `experimental_docgenProvider` preset. The worker imports that module, calls its `createDocgenProvider()`, and folds the returned middleware into a provider chain. Results reach the manager and preview over the Open Service channel, and static builds get per-component JSON snapshots under `services/core/docgen/<id>.json`.

| | Legacy | Docgen Server |
|---|---|---|
| Storybook floor | the whole peer range, 10.0 and later | 10.6+; opt-in on 10.x, on by default on 11 |
| Runs on | dev-server main thread, in a Vite `transform` | Node worker thread, off the critical path |
| Static builds | inlined in the bundle | JSON snapshots written by core |
| Stability | stable since SB 6 | experimental on 10.x; on by default on SB 11 |

Only React ships a provider in 10.5; Vue 3 and Angular added theirs during 10.6-alpha. Our provider needs 10.6 too, for the two helpers it is built on — 10.5 has the types and the preset key but not the ergonomics.

### What we have

- `vitePluginAstroComponentMarker.ts` already owns the client-side `.astro` stub. It detects Astro's browser stub, replaces it with a factory carrying `isAstroComponentFactory` and `moduleId`, and reads the `.astro` source to inline styles and re-emit child imports. It is `enforce: 'post'`.
- `packages/@storybook-astro/renderer/src/preview-defaults.ts` is the single place default `docs.*` parameters live. It is deliberately free of virtual-module imports so the framework's CSF4 `definePreview` can merge it synchronously — CSF-factory stories never see the renderer's `entry-preview` annotation, so anything that must reach both authoring styles goes here.
- `renderer/src/entry-preview.ts` already registers an `argTypesEnhancer` that disables every control in static mode.
- `get-tsconfig` is a dependency, used in `src/lib/resolve-aliased-island.ts`.
- `typescript` is **not** a dependency of the framework package.
- `docs/specs/code-panel-source.md` already anticipates this work: its component-name resolution order starts with `component.__docgenInfo.displayName`.
- The extraction cache is in-memory only. A filesystem cache (`createFileSystemCache` from `storybook/internal/common`) would make cold restarts free and is the obvious next optimisation.

### Prior art

[`astro-docgen-typescript`](https://github.com/SalahAdDin/astro-docgen-typescript) by @SalahAdDin — MIT, roughly 660 lines, unpublished — established the core technique and the output shape this spec adopts: lift the `.astro` frontmatter into a virtual TypeScript source file, serve it from a compiler host that delegates every other file to disk, and read the `Props` declaration off the type checker. Its `Astro.props` destructuring walker is the part worth porting closely.

We reimplement rather than depend on it. An unpublished single-maintainer package is not something to put on the critical path of the docs pipeline, and four of its behaviors need to change — each documented as a decision below.

## Design Decisions

**Decision 1 — Both delivery paths, sharing one extractor.** The legacy path covers the whole `storybook` peer range (`^10.0.0 || ^11.0.0-beta.0`); the Docgen Server is contributed only when the flag is on: `features.experimentalDocgenServer` on Storybook 10.x, `features.docgenServer` on 11, which renamed it and stopped reading the old name. The preset reads whichever name the installed Storybook reads, so the wrong one can never switch off builder docgen while core never starts the service. Shipping the server path alone would leave Storybook 10.0–10.5 with no docgen at all. This mirrors `@storybook/vue3-vite`, which selects between `vue-docgen-api` and `vue-component-meta` on the same flag. Extraction logic lives in one place and neither path duplicates it.

Which path is the default depends on the Storybook major ([Issue #214](https://github.com/storybook-astro/storybook-astro/issues/214)). Storybook 10 never reads a default from a framework, so there the builder path is the default and the Docgen Server is opt-in. Storybook 11 defaults `features.docgenServer` to the `isDocgenProviderEnabled` preset, and the framework exports it as `@storybook/react` and `@storybook/vue3` do, so the Docgen Server is on by default. Without it, `@storybook/addon-mcp` gets nothing from an Astro Storybook unless the project opts in, and Storybook 12 removes builder docgen anyway. The hook returns `false` for a custom `docgen.propFilter` (a function can't cross the worker boundary, see [Prop filtering](#prop-filtering)), which keeps extraction on the builder path; for `docgen: false`, which turns extraction off on both paths; and for no `typescript` with the compiler API. Without it neither path extracts anything, since `docgen/index.ts` needs `createLanguageService` from TypeScript 5.0 or newer too, so leaving the Docgen Server off changes nothing there. The TypeScript check is Storybook's `getTypeScriptForDocgenError`, resolved from the framework package. It isn't in 10.x, so the preset looks it up on `storybook/internal/common` rather than importing it by name. The hook leaves the warning to our extractor, on whichever path ends up running, so a project without TypeScript sees one message. It warns itself only when addon-docs isn't installed and the main config doesn't set `docgenServer`, since the builder path doesn't run the extractor then (with `docgenServer: false` nothing extracts, and with `true` the worker's extractor warns). It gives the extractor's sentence, the TypeScript 7 one when core reports a TypeScript without the compiler API, through a once-only warning, since core applies `features` several times; without it, a project whose components manifest `@storybook/addon-mcp` turns on would get no Astro props and no reason. The hook used to call core's `isTypeScriptReadyForDocgen`, as `@storybook/react`'s does, which wraps the same check and warns; our extractor's warning then repeated it in different words ([Issue #367](https://github.com/storybook-astro/storybook-astro/issues/367)). A test build (`build.test.disableDocgen`) returns `false` before that check. The conditions that keep docgen off or on the builder path (a test build, `docgen: false`, a `docgen.propFilter`) are decided by one function, `whereDocgenCanRun` in `preset.ts`, which `isDocgenProviderEnabled`, `experimental_docgenProvider` and the builder path's `createDocgenIfEnabled` all call, so a new condition can't make them disagree. Which path runs is then read from the final `features`, after addon presets and the main config, so an addon preset that sets `docgenServer` after the framework's moves extraction consistently; the components manifest doesn't depend on it (below). The hook's result isn't cached: core applies `features` more than ten times while the dev server starts ([Issue #367](https://github.com/storybook-astro/storybook-astro/issues/367)), and on `integration/astro7` with Storybook 11.0.0-beta.0 those calls took about 50 ms in all. A project turns the default off with `features: { docgenServer: false }`. Slot rows keep their text controls on the server path too ([Issue #267](https://github.com/storybook-astro/storybook-astro/issues/267), see [Slots](#slots)).

On Storybook 11 the framework's `features` preset also turns on `componentsManifest`, unconditionally, as React's and Vue's do. Where the Docgen Server ends up off (a prop filter, `docgen: false`, no TypeScript, a test build, or `docgenServer: false` in the main config), core writes no `components.json` entries for Astro, the same result `@storybook/addon-mcp` already gives, since it sets `componentsManifest: true` unconditionally in an addon preset that runs after the framework's. An earlier draft turned the manifest on only when the Docgen Server ended up on, but core merges the main config after framework presets, so that meant loading the main config and evaluating a function-form `features` from the preset; without addon-mcp installed, the difference is whether core serves the dev `/manifests/*` routes and writes manifest files for MDX-only docs. With an explicit `docgenServer: true` and `docgen: false`, the manifest lists Astro components without descriptions or props. A `componentsManifest` set in the main config wins either way. On 10.x the preset leaves `features` alone.

The two are **mutually exclusive**. A worker thread has its own module registry, so enabling both would pay the full TypeScript warm-up cost twice for identical output. When the server path is active, the Vite plugin does not inject `__docgenInfo`.

**Decision 2 — Emit the `react-docgen-typescript` shape.** The extractor produces `{ displayName, description, props: { <name>: { name, required, type, description, defaultValue } } }` rather than Storybook's `StrictArgTypes`. `extractComponentProps` in `storybook/internal/docs-tools` consumes that shape directly, routing it through `javaScriptFactory` → `convert()` → `sbType`. That gives JSDoc tag parsing and enum and union control inference for free. Two things it can't do with this extractor's output: drop `@ignore` props, since docs-tools looks for the tag in `description`, so the extractor drops them itself ([Issue #356](https://github.com/storybook-astro/storybook-astro/issues/356)), and print defaults as written, since it quotes a default by the prop's declared type and leaves out `null` and `undefined`, so the renderer's `extractArgTypes` uses the recorded source text instead ([Issue #355](https://github.com/storybook-astro/storybook-astro/issues/355)). Converting to `StrictArgTypes` afterwards is a small mapping over `PropDef[]`, matching `@storybook/react`'s own `extractArgTypes`.

**Decision 3 — One long-lived `LanguageService`, never a program per file.** Measured against `astro/types` in this repo, where a single `createProgram` pulls in 243 source files:

| Strategy | first component | each subsequent |
|---|---|---|
| Fresh `ts.createProgram` per file | 358 ms | 190–711 ms |
| Shared `LanguageService` + `DocumentRegistry` | ~0.9 s once | 0–1.4 ms |

The legacy path runs inside a Vite `transform` on the dev server's critical path, so per-file program creation would cost roughly ten seconds of blocked transform time on a fifty-component Storybook. Steady-state heap for the shared service measured ~170 MB and stayed flat across edit cycles.

Beyond the obvious host members, three are load-bearing. `getProjectVersion()` lets TypeScript skip `synchronizeHostData` when nothing changed — without it every `getProgram()` walks all roots. `resolveModuleNameLiterals()` over a shared module-resolution cache is also where `./Child.astro` maps to that component's own virtual file; `astro/client.d.ts` declares no `*.astro` module, so without this every `.astro` import in frontmatter silently degrades to `any`. And ambient roots must be listed explicitly in `getScriptFileNames()` because nothing imports them: the project's `.astro/types.d.ts` and `src/env.d.ts`, plus a shim of our own declaring `*.astro` and `const Astro: any` — `Astro.props as Props` is otherwise a "cannot use namespace as a value" error.

Invalidation is driven by Vite's watcher into an explicit version map, not by `stat()` polling. Changes under `node_modules` need a dev-server restart, since Vite's watcher ignores it. The service must be `dispose()`d before it is ever replaced or the `DocumentRegistry` retains every acquired source file.

### The virtual TypeScript file

**Decision 4 — The virtual file is `<component dir>/<Name>.astro.ts`, and preserves byte offsets.** The prior art names it `virtual-frontmatter.ts` with no directory, so `./types` resolves against the process working directory instead of the component folder. The failure is invisible: TypeScript's error type still stringifies to the written type name, so the table looks plausible while `getApparentProperties()` returns nothing. This is very likely a contributing cause of #110.

Placing the file beside the component makes relative imports, tsconfig `paths`, package `exports` conditions and nearest-`package.json` resolution all behave exactly as they do for a real file in that folder. The `.astro.ts` suffix matches `@astrojs/language-server`, `svelte2tsx` and `vue-tsc`.

The virtual text is the **whole `.astro` file with everything outside the frontmatter blanked** — the opening `---` becomes `// `, and the template is replaced by spaces with every newline preserved. Every TypeScript position is then the exact offset in the real file, so diagnostics and declaration positions need no translation, and no prelude shifts line numbers. Compiler options come from the project `tsconfig.json` via `get-tsconfig`; `rootDir` is left alone, and virtual files enter through `getScriptFileNames()` because a user's `include` never covers `.astro`.

### Heritage rewrite

**Decision 5 — Rewrite `interface Props extends …` to a type alias when TypeScript rejects the heritage clause.** The component in #110 is written as:

```ts
interface Props<Tag extends HTMLTag = "button" | "a"> extends Polymorphic<{ as: Tag } & ButtonVariants> { … }
```

That is not valid TypeScript. `Polymorphic<…>` bottoms out in a deferred indexed access on a type parameter, and an interface may only extend types with statically known members (TS2312). TypeScript drops the entire base type: **three props are extracted instead of roughly two hundred**, with `as`, `variant`, `size`, `color` and `href` all missing. Astro's documented polymorphic idiom is the type alias, which has no such restriction.

Rewriting the declaration in the virtual file to `type Props<T…> = A & B & { members }` yields zero diagnostics and 199 apparent properties. The rewrite is conditional — applied only when the declaration is an interface, has heritage clauses, and `getSemanticDiagnostics` (measured at 4 ms) reports TS2312 within its range — because rewriting unconditionally would change declaration-merging semantics for the common case. It is applied as a TypeScript text edit rather than a regex; real `extends` clauses span lines and nest angle brackets.

**Decision 6 — Instantiate generics with their defaults, and merge across union constituents.** `getDeclaredTypeOfSymbol` on a generic `Props` returns `Props<Tag>` with the parameter unapplied. Appending `declare const __SB_PROPS__: Props;` to the virtual file and reading `getTypeAtLocation` on it applies the defaults; a parameter with no default falls back to its constraint, then `unknown`.

One subtlety justifies extra work. `keyof (A | B)` is the *intersection* of keys, so a union-defaulted tag collapses the surface:

| Instantiation | props | notable |
|---|---|---|
| `Props<"a" \| "button">` | 198 | `href` **absent** |
| `Props<"a">` | 206 | `href` present |
| `Props<"button">` | 210 | `type` present |
| merged | 218 | both |

When the resolved default is a union of eight or fewer string literals, instantiate once per constituent and union the property sets — sub-millisecond on a warm checker. The cap keeps `Tag extends HTMLTag = HTMLTag` from expanding to every HTML element.

### Prop filtering

**Decision 7 — Drop props declared *exclusively* under `node_modules`, and always keep destructured names.** A `Props` extending `HTMLAttributes` or `Polymorphic` measured at 199 properties, of which 191 come from `astro/astro-jsx.d.ts`. Unfiltered, every Astro props table is unusable. Three corrections to the conventional `react-docgen-typescript` recipe:

- **Filter on declaration source files, not `prop.parent`.** Props derived from `VariantProps<typeof x>` are `PropertyAssignment` nodes inside an object literal, so the prior art's parent lookup returns `undefined` for exactly the variant props authors care most about.
- **Keep a prop when *any* declaration sits outside `node_modules`.** A locally redeclared `disabled` also has a declaration in `astro/types`; an any-declaration-matches filter silently deletes it. Verified: the loose form keeps only `variant`, the correct form keeps `disabled` and `variant`.
- **Always keep names bound in the `Astro.props` destructuring pattern**, whatever their declaring file. We already walk that pattern for defaults, and it is the author's own statement of the public surface. On the #110 button this recovers `as`, `href` and `class` with no hardcoded allowlist.

Net effect on that component: roughly nine meaningful rows instead of three or two hundred. `docgen.propFilter` overrides the default using the `react-docgen-typescript` signature. A prop whose JSDoc has `@ignore` is dropped before the filter runs, so a filter can't bring it back.

### Description precedence

**Decision 8 — Resolve descriptions through the AST, and strip non-standard tags.** A "floating" JSDoc block is not floating — TypeScript attaches it to the following statement, so `ts.getJSDocCommentsAndTags` finds it reliably. Precedence, first non-empty winning:

1. The first frontmatter statement whose JSDoc carries `@component` or `@description` — using the tag's text if present, otherwise the block's free text.
2. JSDoc on the `Props` declaration.
3. The frontmatter's leading `/** */` block, whatever statement it attaches to.
4. Empty.

Rule 3 deliberately does not exclude blocks attached to an import. Astro frontmatter puts imports first, so a description written at the top of a file usually lands on one — `PageCard.astro` in this repo is shaped exactly that way, and excluding imports silently dropped its description. What keeps the rule honest is that the block must be the *first* thing in the frontmatter; a JSDoc on the third import or on some mid-file constant is not a component description.

The prior art takes the first `/** */` in the file by regex, which happily picks up a license header or a JSDoc on an import.

Separately, `description` carries only the free text before the first tag; everything else goes to `__docgenInfo.tags` / `DocgenPayload.jsDocTags`. Storybook's `parseJsDoc` understands `@param`, `@returns`, `@deprecated` and `@ignore` only, and the #110 component's `@preview`, `@usage` and `@examples` blocks contain markdown and JSX that would otherwise render as noise. Because `@ignore` then never reaches docs-tools' `parseJsDoc`, the extractor drops a prop marked with it, so it has no row in the table and no line in `apiDescription`. It reads the tag from the prop's declarations inside the component's own `Props`, not from `symbol.getJsDocTags`, which falls back to a base interface's tags when an override has none and merges the tags of every declaration of an intersection's property, so `@ignore` on a base prop doesn't hide one `Props` redeclares ([Issue #373](https://github.com/storybook-astro/storybook-astro/issues/373)). A redeclaration counts only when the member is written in the top-level `Props` statement itself: an inline member of `interface Props`, or of an object literal in `type Props = …`. One in a separate named interface that `Props` extends or intersects (`type Props = BaseProps & Own`, `interface Props extends BaseProps, Own {}`) counts as inherited, so a base's `@ignore` or `@default` still applies to it. Telling such a helper apart from a base needs a broader rule for which declarations belong to the component, and one based on the declaring file still fails when the base is in the same file. A prop `Props` only inherits, with no declaration of its own there, takes TypeScript's merged tags, so it's dropped when any declaration it comes from has `@ignore`, including a base's base past a base that redeclares the prop without one. A `Props` written as a union takes the merged tags too, since a union alternative isn't an override: `@ignore` on any constituent, named interface or inline object literal, drops the prop. That is decided from the syntax: `type Props = A | B`, parentheses aside. TypeScript normalizes `Base & Own & (A | B)` into a union of intersections, but that `Props` overrides `Base` like any other intersection, so it isn't treated as a union. Otherwise a prop `@ignore` marks on any of its declarations in `Props` is dropped.

### Failure modes

**Decision 9 — Docgen is a side channel and never breaks rendering.** `transform` returns `null` on any failure and never throws. A wrong props table is cosmetic; a thrown error in a Vite `transform` is a blank preview iframe.

- **No TypeScript.** `typescript` is an optional peer dependency, loaded through a guarded dynamic import, with a version floor of 5.0 (`resolveModuleNameLiterals` and `getJSDocCommentsAndTags` behavior varies below it). One deduplicated warning, then docgen is skipped.
- **Type errors.** Diagnostics are *signal, not gate*. A file with an unresolved import, a missing default export and an `Astro`-as-value error still yielded correct types for every resolvable prop; refusing to extract unless diagnostics are empty would disable docgen for most real projects. TS2312 triggers the heritage rewrite; an unresolved-module diagnostic triggers a one-time warning naming the specifier, because that is the failure users cannot otherwise see.
- **No `Props` declaration.** Common for slot-only components. Return `{ displayName, description, props: {} }` rather than nothing, so the description still reaches autodocs. Bail before touching TypeScript when there is no frontmatter at all.

Failures are cached by content hash so a component that legitimately yields nothing does not re-run a type check on every HMR tick. In the worker path, failures are reported on `DocgenPayload.error`. Default values are narrowed to `string | number | boolean | null`, with their source text alongside, before code generation so nothing can throw at serialization time.

**Decision 10 — Scan frontmatter with the existing house pattern.** `vitePluginAstroComponentMarker.ts` already extracts frontmatter with a line-anchored regex in `extractAstroImportSpecifiers`. Do the same rather than adopting `@astrojs/compiler`'s asynchronous WASM `parse()` — it keeps extraction synchronous, avoids a WASM load inside a worker thread, and matches the file it sits beside.

## Extraction Spec

Given a `.astro` file, the extractor produces:

| Field | Source |
|---|---|
| `displayName` | file basename without `.astro` |
| `description` | per [Description precedence](#description-precedence), free text only |
| `tags` | JSDoc block tags other than the description |
| `props[name].type.name` | `checker.typeToString`, with `\| undefined` stripped for optional props |
| `props[name].type.untruncated` | `checker.typeToString` with `NoTruncation`, only when it differs from `type.name`; `apiDescription` prints it, the table keeps the summary |
| `props[name].type.value` | literal union constituents, when the type is a union of literals |
| `props[name].required` | not optional **and** no destructuring default |
| `props[name].description` | `symbol.getDocumentationComment(checker)` |
| `props[name].defaultValue` | destructuring default, else the `@default` tag, else absent |
| `props[name].parent` | declaring interface or type alias; falls back to the declaring source file and nearest named ancestor |

Default values are read from the top-level `Astro.props` destructuring, including the `as Props` and `satisfies Props` forms. A default is `{ value, source }`: `source` is the initializer's source text, and `value` is the initializer as a plain literal where it is one (its source text otherwise), kept for `docgen.propFilter` functions that read it. The renderer's `extractArgTypes` and `apiDescription` use `source` as the table's summary instead of docs-tools' default formatting, which quotes a default by the prop's declared type, dropping the quotes from `href = '/home'` on `string | URL` and adding them to `title = defaultTitle` on `string`, and leaves out `null` and `undefined` ([Issue #355](https://github.com/storybook-astro/storybook-astro/issues/355)). A quoted key names the prop without its quotes, so `'aria-label': ariaLabel = 'Close'` is the default of `aria-label` ([Issue #373](https://github.com/storybook-astro/storybook-astro/issues/373)). When the destructuring has no default, a prop's `@default` tag supplies one, with the tag's text as `source`, so the table and `apiDescription` print it as the tag writes it, and `value` parsed from that text as a destructuring initializer's is (a plain literal where it is one, the text otherwise) ([Issue #371](https://github.com/storybook-astro/storybook-astro/issues/371)). The tag is read with the same rule as `@ignore`: from the prop's declarations in the component's `Props`, or from TypeScript's merged tags when `Props` only inherits the prop or is written as a union, so a base's `@default` neither overrides the component's own nor shows on a prop `Props` redeclares without one. The tag doesn't change `required`: only a destructuring default lets a caller leave a non-optional prop out.

| Frontmatter | `defaultValue` |
|---|---|
| `const { a = 'x' } = Astro.props` | `{ value: 'x', source: "'x'" }` |
| `const { a = 42 } = Astro.props` | `{ value: 42, source: '42' }` |
| `const { a = null } = Astro.props` | `{ value: null, source: 'null' }` |
| `const { a = defaultLinks } = Astro.props` | `{ value: 'defaultLinks', source: 'defaultLinks' }` |
| `const { 'a-b': ab = 'x' } = Astro.props` | `{ value: 'x', source: "'x'" }`, on prop `a-b` |
| `const { a } = Astro.props` + `/** @default 'x' */` | `{ value: 'x', source: "'x'" }`, the tag's text as `source` ([Issue #371](https://github.com/storybook-astro/storybook-astro/issues/371)) |
| `const { a } = Astro.props` | absent → prop is required |

## Slots

Slots are part of an Astro component's API but have no TypeScript declaration, so `docgen/slots.ts` reads them from the `.astro` source text, without the checker (issue #188). `AstroDocgenInfo.slots` lists them in the order they first appear:

| Source | Slot |
|---|---|
| `<slot />` in the template | `default` |
| `<slot name="x" />` or `name='x'` | `x` |
| `<slot name={expr} />` | none: the name is only known at render time |
| `Astro.slots.render('x')` or `Astro.slots.has('x')` in the frontmatter | `x`, after the template's slots |
| A `<slot>` inside `<!-- … -->` or `{/* … */}` | none |

A comment starting with `@slot`, directly before a `<slot>` with only whitespace between them, is that slot's description. It's the convention `vue-docgen-api` uses. Each name is listed once, with the first description found. Every slot is optional, as Astro slots are.

The template is scanned with one regex that matches comments and `<slot>` elements together, so a commented-out slot is consumed by its comment. That keeps extraction synchronous, as [Decision 10](#design-decisions) chose for the frontmatter. A component with slots but no frontmatter still yields docgen, with an empty props table.

The renderer's `extractArgTypes` turns each slot into a row keyed `slot-<name>`, in the `slots` table category, with a text control (issue #203). The prefixed key is very unlikely to collide with a prop. Slot content lives in `args.slots`, so `renderer/src/slotArgs.ts` owns the mapping between the two:

- `splitStoryArgs` splits a story's args into props and slots, folding each `slot-<name>` arg into `slots`. An edit in the slot's control wins over `args.slots`. Only real edits count: given the story's `initialArgs`, a `slot-<name>` arg still equal to its initial (seeded) value defers to `args.slots`, so `updateArgs({ slots })` from a play function or decorator, a `slots.*` URL arg and the `slots` JSON editor keep working. The canvas, Show code, the static prerender, server mode and `renderStory` all read args through it. The canvas and Show code pass `initialArgs`; the other three don't need to, since their args are the initial ones.
- The `seedSlotArgs` args enhancer starts each control at the story's string content for that slot.
- The `lockNonTextSlotControls` argTypes enhancer removes the control from a slot whose story content isn't a string, such as a component. It sets `control: { disable: true }` rather than `control: false`, since addon-docs shows a "Setup controls" link for the latter. When the story's `args.slots` fills at least one slot and every slot it fills has a `slot-<name>` row with an enabled text control (string content), it also disables the control on the inferred `slots` row, whose JSON edits an edited per-slot arg would override. A slot holding non-string content, or an empty `args.slots`, keeps the JSON editor, since it's then the only Controls editor for that content. The row stays in the table.
- On the Docgen Server path the preview gets no `__docgenInfo`, so it has no `slot-<name>` argTypes; the payload's rows reach the manager, whose `mergeServiceArgTypes` deep-merges the preview's argTypes over them with `combineParameters` (issue #267). With the flag on (`FEATURES.experimentalDocgenServer` or `docgenServer`; the renderer doesn't check which name the running Storybook reads), `lockNonTextSlotControls` therefore adds a `slot-<name>` row for each slot an Astro story fills that has no preview row: `name` set to the slot, the `slots` category, and a text control, or `control: { disable: true }` for non-string content. The merge keeps the payload's description and type, and the lock wins over the payload's text control. Without a payload row (no TypeScript, `docgen: false`, or a meta component that can't be resolved statically), the preview's row is the slot's only control, and Storybook infers its type from the arg. `seedSlotArgs` then seeds each string slot from those rows, as on the builder path, and the `slots` JSON editor locks under the same rule, since every filled slot now has a row. A story delegated to a framework renderer (`parameters.renderer` other than `'astro'`) is left alone, since only the Astro path folds `slot-<name>` args back into `slots`. In static builds, `disablePrerenderedControls` in `entry-preview.ts` runs after `lockNonTextSlotControls`, so its loop sets the added rows to `control: false` like any other row. As a backstop, `splitStoryArgs` ignores a `slot-<name>` value for a slot whose story content (in `initialArgs`) isn't a string, so a stray value can never replace a component.
- Slot rows use the object form `control: { type: 'text' }`. Storybook only normalizes the `'text'` shorthand on argTypes a story writes, not on enhancer output, and addon-docs renders no control for the bare string.

## Implementation Plan

### Step 1 — The extractor

`packages/@storybook-astro/framework/src/docgen/`, with no Storybook or Vite imports so it unit-tests in isolation:

- `types.ts` — the output shape from Decision 2, and `AstroDocgenOptions`.
- `tsProject.ts` — the shared `LanguageService`, `DocumentRegistry` and host from Decision 3.
- `virtualFile.ts` — frontmatter scanning, offset-preserving blanking, and the `Props` probes.
- `propsDeclaration.ts` — the conditional heritage rewrite and the union-constituent split.
- `description.ts` — the precedence order, and splitting block tags out of the description.
- `defaultValues.ts` — the `Astro.props` destructuring walker, ported closely from the prior art.
- `propFilter.ts` — the Decision 7 default plus overrides.
- `extract.ts` — orchestration: instantiation, union merge, prop building, filtering.
- `index.ts` — the runtime: the guarded TypeScript import, tsconfig discovery, the
  extraction cache, and trimming absolute paths out of anything bound for the bundle.

Add `typescript` as an optional peer dependency and to `tsup.config.ts` `external`.

**Exit criteria**: `src/docgen/*.test.ts` green, covering every measured failure above — the TS2312 heritage case (3 props before the rewrite, 199 after), a relative frontmatter import and a `Props` imported from a sibling module (both silently empty if the virtual path is wrong), `VariantProps` props with no `prop.parent`, a locally redeclared `disabled`, `href` reachable only through the union merge, literal unions, `Astro.props as Props`, a component with no `Props`, and one with no frontmatter.

### Step 2 — Legacy path

- Extend `vitePluginAstroComponentMarker.ts` to attach `__docgenInfo` to the stub it already generates. Its `transform` becomes async. Warm the service in `buildStart` without awaiting, so the one-time cost overlaps Storybook's boot.
- Add `docgen?: false | AstroDocgenOptions` to `BaseFrameworkOptions` in `src/types.ts`, threaded through the existing `options` object in `viteFinal`. Skip when the docs addon is absent, when `build.test.disableDocgen` is set, and for `.astro` files reached only as children.
- New `renderer/src/entry-preview-argtypes.ts` exporting `parameters.docs.{extractArgTypes, extractComponentDescription}` and `argTypesEnhancers: [enhanceArgTypes]`.
- Register the `docs.*` extractors in `preview-defaults.ts` so both the CSF3 annotation and the framework's CSF4 `definePreview` pick them up.

`enhanceArgTypes` must run **before** the static-mode enhancer in `entry-preview.ts`. Reversed, newly extracted props appear with live controls in a static build, where they do nothing.

**Exit criteria**: an autodocs page in `integration/astro6` shows a populated description and props table with no `argTypes` in the story file.

### Step 3 — Docgen Server provider

Shipped against Storybook 10.6, which is where `createLazyDocgenMiddleware` and `createMetaComponentResolver` became available (see [Issue #173](https://github.com/storybook-astro/storybook-astro/issues/173) for why it waited).

- `src/docgen/docgen-worker.ts` exports `createDocgenProvider()`, satisfying `DocgenWorkerModule`. It is a thin lifetime wrapper: `createLazyDocgenMiddleware` builds the extractor on the first eligible request and memoizes it, and returning `undefined` from `extract` delegates downstream. The merge convention in Storybook's `docgen/types.ts` is that helper's job, not ours.
- `src/docgen/docgen-payload.ts` turns one index entry into a `DocgenPayload`: resolve `meta.component` back to a file with `createMetaComponentResolver({ extensions: ['.astro'] })`, run the extractor, convert with the renderer's `extractArgTypes`, and resolve the description through `extractComponentDescription` so the CSF meta docblock wins the same way it does for every other framework's provider.
- The payload also carries `apiDescription`, Markdown built by `src/docgen/apiDescription.ts` from the same argTypes ([Issue #353](https://github.com/storybook-astro/storybook-astro/issues/353)). Core's docs toolset strips `argTypes` before it formats a component for `@storybook/addon-mcp`, and builds its props section only from React docgen fields, so without it an agent gets no props. The props section copies core's React `formatPropsSection` shape (a fenced `export type Props = { … }`), with the extractor's untruncated type text in place of the table's summary, a literal union printed as its members (the table summarizes it as `enum`, and an aliased union's type text is only the alias name), and a `## Slots` list follows. Defaults print from `defaultValue.value`, the initializer's source text, as the table does. Only whitespace around line breaks is collapsed, so a multi-line array default stays on one line and spaces inside a string literal stay.
- `src/preset.ts` exports `experimental_docgenProvider`, returning a descriptor only when the feature flag is set, and, for Storybook 11, `isDocgenProviderEnabled` and `features`, which set that flag's and `componentsManifest`'s defaults ([Decision 1](#design-decisions)).
- `src/preset.ts` also exports `experimental_manifests`, which declares the engine (`meta.docgen: 'astro-docgen'`) for the components manifest. Core builds `components.json` from the provider's payloads but requires the renderer to name the engine, and fails manifest generation without it when `componentsManifest` is also on ([Issue #183](https://github.com/storybook-astro/storybook-astro/issues/183)). Core types `meta.docgen` as a union of its first-party engines; the value is only displayed in `components.html`, so ours is cast until the union has an entry for it.
- `./docgen-worker` is in the package exports and `tsup.config.ts` — core imports the descriptor's module specifier by absolute path, so it has to be separately emitted.
- `./extractArgTypes` is a new renderer export. The conversion is shared with the legacy path rather than reimplemented, which is what makes the two paths produce byte-identical tables.
- `src/preset.ts` also exports `experimental_storyDocsProvider` ([Issue #354](https://github.com/storybook-astro/storybook-astro/issues/354)). Core applies it only with the Docgen Server on and runs it in the dev server's process, not the worker. Storybook 10.6 and Storybook 11 prereleases before 11.0.0-rc.2 chain providers as functions; from rc.2 they're objects that hold the function as `extract` (plus an optional `printHole`; storybookjs/storybook#37205, [Issue #420](https://github.com/storybook-astro/storybook-astro/issues/420)). The preset checks the shape it receives, not the Storybook version, and returns the same shape. Its payload sets `import` to `undefined` over the rest of the chain's, since another provider's import would print above snippets that already import their component. It imports `src/docgen/story-docs-payload.ts` on the first request: the `csf-tools` helpers it uses landed in 10.6. Each story's snippet comes from the renderer's `generateAstroSource` (the `./generateAstroSource` export), with the story's or meta's `docs.source.objectProps` and the args as their own `initialArgs`, so it matches Show code for the story as written (a hand-written `docs.source.code` is used as is), and is self-contained: the payload sets no `import`, because core prints it above the snippet, outside the frontmatter. Args are read with core's `createStoryArgsResolver`, whose nodes are Babel on 10.x and oxc ESTree on 11, and turned into values only when every arg is a literal; otherwise the story gets core's `noSnippetWarning` and no snippet, rather than a usage sample missing an arg. Functions are the exception, since Show code leaves them out too: a call to `fn` bound to `storybook/test` or `@storybook/test` (checked through the resolver's `imports`, so a renamed import counts) reads as `undefined`, and the method-shorthand args core moves into `unresolved` are filtered back out. A `docs.source.code` that is present but not a literal gets a warning instead of a generated snippet that would contradict it. Two more cases get a warning and no snippet. A story csf-tools marks `__isArgsStory: false` (a `render` or CSF2 function that takes no args) draws something its args don't describe, which is the case core's `shouldSkipStoryDocsEmit` and `@storybook/vue3`'s provider skip too; a `render` that takes args keeps its snippet, as in Show code. And a story or meta `parameters` that isn't an inline object, spreads another object or sets `renderer` to something that isn't a literal can hide a delegated renderer; with the Docgen Server on, a standalone `<Source>` block prefers the service snippet for an args story (Show code under a story, from `<Canvas>`, never reads it), so a guessed Astro snippet would replace the delegated story's runtime one, while a warning lets the block fall back to it. Storybook 11 renamed `sourceOf` to `oneLineTextOf`, so the module looks up whichever exists instead of importing it by name.
- On Storybook 11 (the object-shaped provider), each generated snippet also carries a `template` ([Issue #444](https://github.com/storybook-astro/storybook-astro/issues/444)): the snippet split into code and holes by the renderer's `generateAstroTemplate`, which `generateAstroSource` joins, so the two can't drift. The holes are `attr` (one per prop in the story's args, also one the snippet leaves out, so a value set later prints in its alphabetical place), `const` (an object prop's frontmatter `const`), and two spread holes: `attrs`, for props the args don't have, and `children`, the tag's end and its slots, which carries the story's printed slot content so an edited `slot-<name>` arg replaces only its slot, and the names of the slots whose story content isn't text, whose `slot-<name>` args it ignores as the canvas does (#267). Two more holes print nothing and only stop the fill, which makes core show the snippet as written with the `UnprintableArgError`'s warning on every surface, `<Source>` blocks included. `slotsArg`, in a story that sets `slots`, throws once `slots` is unset: core gives spread holes only the args that are set, so the `children` hole would keep the story's slot content, which the canvas no longer shows. `unfollowable`, one per arg the provider names, throws on any change to that arg. The provider names each arg whose argTypes in the story or meta have a `mapping` (core fills a template with `unmappedArgs`, so it would print the option's key where the canvas gets the mapped value) or an `if`, with the arg the `if` reads (core passes the conditional arg even when the `if` keeps it from the canvas). It reads the argTypes statically; a story whose `argTypes`, or one of its argTypes, isn't written inline, or whose `if` reads a global, gets no template, since a mapping or condition could hide there. ArgTypes set in `.storybook/preview.js` aren't read, so a `mapping` there still fills in the key on a `<Source>` block; the decorator covers the Code panel and Show code. The tag's layout is fixed by the story's args; a changed value prints into it. An object a control gives a prop that has no `const` (the story left it out or didn't set it as an object) is written out in its attribute; `attr` holes carry the tag's `breakTag` and `attrs` its `separator`, so on a one-line tag that literal isn't indented as if the attribute had its own line. The provider returns `printHole`, the renderer's `./register-print-hole` module, which stores `printAstroHole` under core's `Symbol.for('storybook/docs-tools/print-hole')` rather than importing `registerPrintHole`, since `storybook/internal/docs-tools/snippets` doesn't exist on Storybook 10 and the preview imports the module on both (from `entry-preview-docs`, and from the framework's `index.ts` for CSF factories). `printAstroHole` throws an `UnprintableArgError`, which core recognizes by name, for any value it fails to print: one `printLiteral` can't write, or a `toJSON` or getter that throws (`readArg` marks errors thrown while reading the value). Any other error is a bug in the printer and is thrown as it is, which core logs and answers with the snippet as written. A template always has the component's import (the provider passes `importPath`), and each `const` hole carries its own blank line before it, so a cleared `const` takes its blank line with it and the filled frontmatter matches a fresh snippet's; fresh snippets put a blank line between consts for the same reason. A tag laid out one attribute per line keeps its `/>` on its own line once every attribute is cleared, since the `children` hole sees only the args that are set and can't tell. Core registers one printer for the whole provider chain, so ours replaces the next provider's `printHole`, and the provider strips `template` from the stories files it passes on, which keep their snippets as written. The printer slot is one global, though, and on Storybook 11 `@storybook/react`, `@storybook/vue3` and `@storybook/svelte` set it from their `entry-preview-docs`, `preview` and package index modules, and `storybook-solidjs-vite` from `renderer` and `renderer/docs` (the `entry-preview` modules the framework loads for delegated stories don't). Since every template in an Astro Storybook is ours, `registerPrintHole.ts` defines the slot with a getter that returns `printAstroHole` and a setter that ignores a later registration. `sourceDecorator.ts` stays for Storybook 10, and for Storybook 11 with the Docgen Server or live snippets off, where nothing fills a template. CSF3 previews get it from `entry-preview-docs`, and the framework's `definePreview` adds it ahead of a CSF-factory preview's own decorators, since those previews never load the renderer's annotations. If the renderer has no `./register-print-hole` export (an older renderer a `resolutions` entry pins), the provider leaves out `printHole` and writes no templates, so only live snippets are lost. It resolves the module once per process and warns once, with the resolve error, unless the project turned `docgenServer` or `experimentalLiveServerSnippets` off, where nothing would follow Controls anyway. With both on, core's story docs addon emits the filled snippet, and the decorator's later emit would replace it in the Code panel and drop core's warning for an arg it can't print, so the decorator skips a story whose story docs have a `template` and the `snippet` it prints for the story as written: its `initialArgs` and the merged `docs.source` parameters. A story whose `args` differ from its `unmappedArgs` is never skipped, since core fills the template with `unmappedArgs`, which would print an option's key where the canvas renders the value its argTypes `mapping` gives it (or an arg a conditional `if` hides from the canvas). Nor is a story whose template has an `unfollowable` hole: a mapping with no entry for the chosen option, or an `if`, leaves `args` and `unmappedArgs` equal, and core would answer a change to that arg with the snippet as written. The decorator compares the two rather than reading the mappings, because on Storybook 11 with the Docgen Server on `context.argTypes` throws in decorators (core's `hideArgTypes`); reading it there made every live-snippet story's check reject, so the decorator never emitted. It reads the `core/story-docs` service (`get`, or `loaded` with `scope: 'all'` when the component isn't loaded yet) as core's `beforeEach` does, and like it keeps each story's load in a `WeakMap` keyed by `context.parameters`: `loaded` extracts again whenever no load is running, so a story with no story docs would otherwise re-parse its stories file (or request the missing JSON in a built Storybook) on every Controls change. A failed load is dropped from the map and tried again. It skips portable stories (`__isPortableStory`), as core does, and leaves an empty `docs.source.code` to core, which reads any `code` that isn't `undefined`: Docs blocks show the empty snippet and the Code panel falls back to the story's source. `@storybook/react` drops its `jsxDecorator` there altogether and accepts core's fallback to the raw story source, but the provider reads only the stories file, so that would lose what it can't see: a story it gives a warning and no snippet, such as one whose args use an imported fixture, would lose the Astro snippet it gets on Storybook 10, and args or `objectProps` set in preview.js and a `mapping` would be ignored. The decorator still emits for those. (A story with a hand-written `docs.source.code` needs no case of its own: every surface prints that code, whatever `type` says.) Core emits from its story docs `beforeEach` (`storyDocsSourceBeforeEach`) once the story docs load and the story's previous emit, with any async `docs.source.transform`, settle, so its emit can land on either side of the decorator's. It does so whenever the Docgen Server is on, live snippets or not, so with live snippets off the static snippet could land last on a cold first render; the decorator handles both cases the same way. It keeps its snippet per story until the story's next render and listens for `SNIPPET_RENDERED`: an event for the story that isn't one of its own emits (counted per story until they reach the channel) and carries the same args as the kept snippet's render (compared arg by arg, since a store update keeps the values of the args it didn't change) gets the snippet emitted again, so the decorator's is always the last. It re-emits a microtask later, once core's event has reached every listener: the channel calls listeners in the order they were added, and a Docs block's `SourceContainer` added after the decorator (a Docs page opened after the story rendered in the canvas) would otherwise get the decorator's snippet before core's. An event for other args comes from core's `beforeEach` for the next render, which runs before that render replaces the kept snippet, so re-sending it would put the old args' snippet back (clear the slots, then Reset controls). Its emits pass `previewOnly`, the flag 11's `emitTransformCode` takes as its fourth argument. The decorator sends the `SNIPPET_RENDERED` event itself, as `emitTransformCode` does, so that between the `docs.source.transform` and the channel it can drop a snippet whose render the story has moved on from: an async transform (a formatter) could otherwise settle after core's snippet for the next render and replace it. Core emits for the next render before that render's decorator replaces the kept snippet, and that render may emit nothing of its own (a global that hides an arg through `if: { global }` rerenders with the same args), so the kept snippet is marked as moved on when the story's next render starts (`STORY_RENDER_PHASE_CHANGED` with `loading`, which every render reaches before its `beforeEach`), and when an event for other args arrives. A snippet marked as moved on is never emitted again, and its pending emit is dropped. addon-docs' live Code panel (`LiveSnippetCodePanel`) shows the live snippet over the last emit unless that emit is `previewOnly`. A standalone `<Source>` block (`SourceWithStoryDocsSnippet` in addon-docs' `blocks`) ignores `previewOnly` and shows the service's `liveSnippet` whenever the story docs have a snippet, so there a story the decorator still emits for shows the stories file's snippet, filled with the changed args when it has a template; Show code under a story (`<Canvas>`) reads only emitted snippets, keyed by args, and shows the decorator's. It also emits once the `slots` arg the story sets is unset, which the template can't follow. Without the service, or when the load fails, it emits as before. It reads Storybook 11's `docgenServer` key, so 10.6, whose flag is `experimentalDocgenServer`, always emits. `getService` comes through a namespace import, since Storybook before 10.5 doesn't export it.

Two things are deliberately *not* claimed. A component whose `meta.component` does not resolve to a `.astro` file is passed downstream — a React or Vue story reached through an integration belongs to that renderer's provider. So is a story with no readable `meta.component` at all, which is ambiguous enough to belong to someone else. The one failure claimed on `DocgenPayload.error` is a story file that will not parse, because that leaves the author with a blank page and nothing to go on.

`usesDocgenService` in `src/preset.ts` is the single gate: it reads the flag name the installed Storybook reads (`versions.storybook` major ≥ 11 means `docgenServer`), warns when only the other name is set, and feature-detects the two 10.6 helpers, so on a 10.0–10.5 Storybook the flag is accepted but extraction stays in the builder with a note. The descriptor, the manifests hook and `createDocgenIfEnabled` all read it, which is what keeps the paths mutually exclusive — the flag alone would disable the plugin on a Storybook that then cannot load the worker, leaving no docgen at all.

**Exit criteria** (met): with `features.experimentalDocgenServer` enabled in `integration/astro6`, the props table matches the legacy path's output — verified on the polymorphic `Button`, where both paths render the same enum controls and defaults — and the Vite plugin no longer injects.

### Step 4 — Integration components and stories

The integration environments would currently hide the feature rather than demonstrate it. Around twenty Astro story files hand-write `argTypes` — though only nine distinct blocks, since the astro5/6/7 copies are byte-identical — and `enhanceArgTypes` merges extracted types *under* the author's, so those pages would render unchanged. Two of those blocks have already drifted from their components: `Footer`'s documented `links` default and `Header`'s documented `navItems` default both describe values the components no longer have.

Meanwhile no first-party component exercises the hard paths. There are no uses of `Polymorphic`, `HTMLAttributes`, `VariantProps`, `cva()`, generic `Props<T>` or intersection `Props` anywhere, every `Props` is declared inline in its own file, and while one component carries a real JSDoc block, **no `Props` member in the repository has one at all**.

Order matters: **author JSDoc before removing any `argTypes`**, or the pages go blank in between.

1. Add component and per-prop JSDoc to the nine components carrying workarounds, fixing the two stale defaults in passing.
2. Convert the eleven `//` header comments that already hold real prose into `/** */` blocks — the cheapest description coverage available.
3. Remove the duplicated `argTypes` and `docs.description.component`. Keep `docs.description.story`, which documents story intent rather than component API. Anything surviving should be a deliberate override.
4. Tighten loose prop types encountered along the way — `ImageText` declares `imageSrc: any` while its story's table claims `ImageMetadata | string`.
5. Add the missing fixtures: a polymorphic `Button` modeled on the #110 component, and one component importing its `Props` from a sibling module.
6. Collapse `Astro.mdx`, a byte-identical third copy of the prop catalogue that is already incomplete.

Two components make good first tests. `PageCard.astro` is the only one with both an existing JSDoc block and an overlapping story description, so it proves end to end that a real block reaches the page and displaces the story's copy. `ProjectStats.astro` has the widest surface — eight props, seven defaulted — and no stories at all, so nothing conflicts.

**Exit criteria**: every page whose `argTypes` block was deleted renders equivalent content. One should gain a row: `GithubStars.fallbackStars` is declared in `Props` but missing from its story's `argTypes`.

### Step 5 — Documentation and release

- Rewrite `apps/website/src/content/docs/writing-stories/controls.md`. It currently teaches the workaround as the primary pattern, hand-writing every description and type summary for `ImageText`. Reframe it: JSDoc on the component is the source of truth, `argTypes` overrides it. The static-build section stays.
- Add a page covering the `docgen` framework option, the prop-filter default, and the JSDoc conventions honored.
- Flip the roadmap entry and the feature-table row to ✅ and drop the workaround note.
- Remove the "no docgen info yet" note in `code-panel-source.md` and land the `__docgenInfo.displayName` branch its name resolution already anticipates.
- Note the new files in `AGENTS.md`.

## Known Limitations

- **Slots are read from the source text.** They have no TypeScript representation, so [Slots](#slots) reads `<slot>` elements and `Astro.slots` calls with a regex. A slot whose name is an expression is not listed, and a `<slot>` written inside a template expression's string is.
- **Static builds keep controls disabled.** Extracted props render in the table with their types and defaults, but every control is disabled, because pre-rendered components cannot re-render with new args. On the builder path the static-mode enhancer in `entry-preview.ts` does it. On the Docgen Server path it only reaches rows the preview has, and the manager merges the payload's rows under those, so `experimental_docgenProvider` passes `prerendered` (a non-dev `configType` with `renderMode: 'static'`) in the descriptor's options and `buildDocgenPayload` sets `control: false` on every row (issue #375). Storybook infers a row for each arg that has none after the static-mode enhancer runs (`inferArgTypes` is a second-pass enhancer; with the Docgen Server, core skips it in the preview and `mergeServiceArgTypes` runs it in the manager), so the enhancer also adds a `control: false` row for every key in the story's `initialArgs`. The enhancer can't be a second-pass one itself, since the preview skips those with the Docgen Server on. An arg a project's own `argsEnhancers` add after it runs still gets an inferred control; the renderer's `seedSlotArgs` only adds `slot-<name>` args, which already have rows.
- **`node_modules` changes need a restart.** Vite's watcher ignores `node_modules`, so installing or upgrading a package that contributes types will not invalidate the language service.
- **Untyped components get no props.** A component that destructures `Astro.props` without declaring `Props` yields a description and an empty table; inferring props from the destructuring pattern alone would type every one of them `any`.
- **One extraction engine at a time.** Enabling the Docgen Server disables the Vite-plugin path rather than merging the two.
- **`propFilter` is builder-only.** A descriptor's `options` are structured-cloned onto the worker thread, and a function throws at `postMessage`. A project that needs a custom filter stays on the builder path, which Storybook 11's default does for it; turning the Docgen Server on as well warns.
- **The Docgen Server needs Storybook 10.6.** Our peer range starts at 10.0, so the flag is feature-detected rather than assumed: on 10.0–10.5 extraction stays in the builder and says why.
- **Framework component stories** (`parameters.renderer`) are untouched — their docgen belongs to the delegated renderer, which our framework does not load.

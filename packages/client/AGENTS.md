# AGENTS.md — Web client stack

Rules for `packages/client/*` (the browser side of the dsh web GUI) plus its build entry `apps/web`. They supplement repo-wide [conventions](../../AGENTS.md#conventions) and [package rules](../AGENTS.md). Read [Web Client architecture](../../docs/subsystems/web-client.md), [Slots](../../docs/subsystems/slots.md), [Conversation](../../docs/subsystems/conversation.md), [Client component rules](../../docs/defensive-patterns/client-components.md), and [Conversation and Session rules](../../docs/defensive-patterns/conversation-and-session.md) before changing the corresponding layer.

Packages here use the directory prefix `@deepseek-ai/dsh-client-<name>`.

## Slot, reactive, and component discipline

[Client component rules](../../docs/defensive-patterns/client-components.md) and [Slots](../../docs/subsystems/slots.md) own the review rules for narrow injection, components never seeing `ctx`/React contexts/manual subscriptions, no ReactNode props, stable function components, store boundaries, `useResource`, `useLayoutEffect`/effect bans, key identity, and shared-layer isolation. Standing client-specific constraints:

1. **Registration and slot naming:** use `ctx.slots.register({ name, children?, store?, inject? }, Component)` for extension positions (`<domain>.<entry>.<hole>`) and `ctx.slots.registerFactory()` for reusable assemblies ([applicability](ui-slots/README.md#reusable-component-factories)). The shell alone renders `'root'`. `children` is both declaration and authorization: rendering an undeclared slot or declaring a duplicate fails at load.
2. **Derived props and data-access ladder:** type component props exclusively from the five derived shares (`PropsRuntime<K>`, `PropsRenderSlots<S>`, `PropsRenderFactories`, `PropsStore<H>`, inject face; `Factory*PropsOf` for factories) — never hand-type derived members. Resolve reactive data in order: framework hooks (standing seats + provide/inject-bound `use<Name>`) → declared store (`useStore`/`actions`) → inject callbacks → escalate for a new framework extension point.
3. **Store testing path:** export `createXXXStore()` and instantiate handles inside `apply` (never module-level handles). Production code never calls the factory or `.create()` outside registration; unit tests call `.create()` directly as the zero-machinery path.
4. **Cross-domain value exceptions:** UI domains share JSON-compatible data and callbacks. Documented exceptions: tool `args` may carry the lazy argument reader (republishing when an observed answer changes), and transient file-read/document-preview payloads may carry read-only `Uint8Array` (copied before Worker transfer, never persisted in layout or Session JSON).
5. **Observable identity and republication:** keep both source object identity (hook binding is cached per source) and unchanged snapshot reference identity stable. Whoever rebuilds a published value republishes it through the same source in the same step, and late registrations notify live consumers as part of registering.

## Export discipline (client plugin packages)

The `/client` entrypoint of a UI plugin package is its public browser API, not a convenience barrel (do not restate these rules as per-file comments):

1. **Export no values beyond Cordis loading needs** — `apply` / `inject` (and `Config` where present), plus store factories consumed type-only by components (`ReturnType<typeof createXXXStore>`), and shared types. Keep components, pure helpers, constants, and store handles internal; adding any new value export requires user sign-off. Value exports on the `immediately` plugin packages `ui-slots`, `ui-primitives`, and `ui-dockkit` are a shrinking historical exception, not a precedent.
2. **Same-package tests import internals directly** (`../src/client/...` or `./src/*`). Never widen the public API to make a test compile.
3. **A feature plugin MUST NOT runtime-import or re-export another feature plugin's values, and MUST NOT declare `dsh.client.external` to obtain them.** Use `import type` for declarations, injected Cordis services for behavior, and slots for UI; escalate if neither fits. Shared runtime code belongs only in a narrow static owner (`client/store` or a browser-safe `util/` package), never in `ui-slots`, `ui-primitives`, or `ui-dockkit` value exports; a feature plugin may request a `packages/api/` row via `dsh.client.external`, and transport/generated API assemblies keep their explicit infrastructure edges.

## Layering red lines

[Web Client architecture](../../docs/subsystems/web-client.md#layers-and-ownership) and [shared-layer isolation](../../docs/defensive-patterns/client-components.md#each-shared-layer-keeps-its-own-isolation-level) define the data-object, render-machinery, and presentation layers. Non-negotiables across them:

- **`rpcId` is strictly bidirectional:** the initiator mints, the responder echoes, and minting stays in `client/connection` ([Typert RPC note](../../.agents/notes/implemented/architecture/2026-08-02-typert-remote-method-calls.md)).
- **Notifier publication discipline:** `notifyNow` is only for direct echoes of a user gesture; structural updates use microtask-batched `markDirty`. Live Assistant chunks publish through the Session event feed only and never mark the Session snapshot dirty (`../api/session-controller/src/client/sessions/notifier.ts`).
- **The web layer is pure presentation:** nothing purely visual enters the session log. Tool cards derive from raw call/result events and persisted result metadata, falling back to the generic form on unknown or malformed data.

## Dependency declaration

Npm sections describe installation and development relationships; each build face decides its artifact contents independently. [`verify-package-dependencies`](../../scripts/verify-package-dependencies.ts) enforces package sections and [`verify-client-packages`](../../scripts/verify-client-packages.ts) enforces Client loading and module requests.

Before editing manifests, dependencies, assets or bundle boundaries, follow the [dependency rules](AGENTS-reference.md#dependency-declaration). Keep browser and Host dependencies separate. Only the root declares React types.

## Build-time browser environment

Client code may statically read `process.env.DSH_CLIENT_*` (public artifact content, no dynamic lookup or enumeration; unset names resolve to `undefined`). Vite, dynamic tsdown bundles, and client Node halves share the same build values (`dev:web` supplies them to source Host launches). Complete builds write a digest record validated by release packing and built Web tests; use runtime configuration for values that change after build.

## Shared modules and the module graph

Use the [module graph rules](AGENTS-reference.md#shared-modules-and-the-module-graph) before changing imports, externals, shared identity or startup. The baseline lives in [web/src/platform.ts](web/src/platform.ts).


<a id="hand-written-package-roots"></a>
### Hand-written package roots

Import these packages via `/client`. See [root compatibility](AGENTS-reference.md#hand-written-package-roots).

### The module graph sits below cordis DI

Keep Cordis service injection separate from module loading and manifest metadata. Check the [ordering rules](AGENTS-reference.md#the-module-graph-sits-below-cordis-di) before changing activation.

## Conversation Node discipline

Follow [Conversation](../../docs/subsystems/conversation.md) and [Conversation and Session rules](../../docs/defensive-patterns/conversation-and-session.md). Register one `ConversationNodeDefinition` and its keyed `conversation.chat.node` renderer per Chat business feature (never add feature switches to `Session`, `SessionManager`, or shared list/seat components). `match(event)` reads only the current `SessionEventLike`, multi-input Contexts share one stable business id with deterministic `seq` replay, packed rows are update-only (implement both scalar and `chunkrow/*` branches without expanding members), and append hot paths never scan the full event window (accumulate in State and publish same-Turn/Step facts via `buildLocationData()`).

## Directory regime (plugin packages)

One UI feature = one plugin package (`src/client/` browser half). Multi-domain packages isolate domains (`contract/` shared API, non-cross-importing domain folders, single cross-domain `apply.ts`; enforced by `scripts/verify-client-domain-graph.ts`). Register through `slots.register` / `slots.registerFactory` in `apply`, never module-level side effects.

## Styling and localization

Follow [docs/web-styling.md](../../docs/web-styling.md) (shared `--dsw-*` tokens in `ui-theme/src/styles/`, CSS Modules + `clsx`, no literal colors/component libraries/Tailwind, English code comments), [dsh-client-ui-ux](../../.agents/skills/dsh-client-ui-ux/SKILL.md), and [dsh-responsive-ui](../../.agents/skills/dsh-responsive-ui/SKILL.md). Menus (including custom listboxes, except the listed schedule containers) use `Menu` or `MenuSurface` preserving shared transparency and blur ([component rules](../../docs/web-styling.md#component-rules)).

UI copy follows the root [locale-owned copy rule](../../AGENTS.md#conventions) (`verify-client-ui-i18n`): Cordis-free primitives require complete label props and own no fallback copy, user/model/wire data stays verbatim, and internal matching uses discriminants or stable ids rather than localized text.

## Search and filter

User search queries over a list follow one rule, so a query finds the same item in every list. Unlike internal matching above, user query matching reads localized text:

- Rows display the current locale; matching covers every language the value carries. A `LocalizedText` carries all of its languages; text resolved through `t()` carries only the active one.
- Matching covers the text a row shows or the user can copy: names, titles, labels, descriptions, and ids. A menu whose default highlight spans several sources, such as the `/` menu, matches names and labels only, so a description hit in one group cannot take Enter from the name another group matched.
- Names, titles, labels, and readable ids match as substrings or as fuzzy subsequences that start at a word start, so `cpt` finds `compact`. Descriptions, prompts, paths, and opaque ids such as UUIDs match only as contiguous substrings. Matching ignores case, width, and diacritics, and every space-separated term must match.
- Results rank name prefix, then name substring, then fuzzy name, then text substring; equal matches keep the list's own order.
- Facet selections, such as status, category, or label filters, stay exact.

The rule covers lists filtered in memory, including a Host search that supplies a Client list, such as `@` Session candidates; [`TextSearchIndex`](../util/text-search/README.md) implements it for both. Searches backed by their own index keep their matcher: Session content search runs literal SQLite full-text terms over Session text, and the plugin market ranks its paged index on the Host. The sidebar's title, Workspace, and id matching follows this rule; only its content results use the full-text matcher.

## Testing and local check ladder

Follow [docs/testing.md](../../docs/testing.md). Component specs use a first-line `// @vitest-environment jsdom` pragma, render with realistic props or a driven fixture runtime, and assert user-visible behavior (not class names, hook internals, or render counts); unreachable defensive arms require `/* v8 ignore -- <reason> */`. Run the narrowest rung that covers your change:

1. **Every GUI code change:** `pnpm run test:gui` (fast inner loop; no browser/server).
2. **Changes affecting assembled browser or visible UI/conversation output:** also run `DSH_SNAPSHOT=replay pnpm run test:web` (`refresh` only after confirming intentional output changes; `record` with key to re-record).
3. **Before a PR:** select narrow checks with [dsh-pre-push-checks](../../.agents/skills/dsh-pre-push-checks/SKILL.md).

If `test:gui` is red on untouched code, neither silently fix nor ignore it — report it in your handoff.

## New plugin package checklist

Follow the [package checklist](AGENTS-reference.md#new-plugin-package-checklist) for skeleton, registration, manifest, slots and bundle validation.

## New component checklist

Follow the [component checklist](AGENTS-reference.md#new-component-checklist) for primitives, props, tests, styles, copy and review.

# Adaptive visual language

Reusable contract for Origin projects. Pierloom's first use is the Applications workspace, then Reports. The current module is `status/visual-language.v235-<content-hash>.js`. `v233` and `v234` stay in the package so a tab that already loaded one keeps working. The module has no Pierloom imports and does not call a model at runtime.

## Resolve a visual

```javascript
OriginVisualLanguage.resolveVisual(meaning, purpose, theme, mode, { forcedColors: false })
```

- `meaning` is a registry key such as `attention.failing`, `role.mcp`, `state.first-use` or `path.route`.
- `purpose` is `section`, `card`, `navigation`, `transition`, `state` or `control`. A purpose the meaning does not allow resolves to text.
- `theme` is `light` or `dark`. Anything else is dark.
- `mode` is `adaptive`, `icons` or `text`. Anything else is text.
- `forcedColors: true` never returns an illustration.

The same inputs return the same frozen object. `kind` is `illustration`, `icon` or `text`. An illustration includes `file`, `sha256`, `alt` and the Lucide `icon` used when the image fails. Text mode and an unknown meaning return text only.

## What may be drawn

Prefer a Lucide icon the project already ships. Generate an illustration only when it adds a fact the icon cannot, and record why. Pierloom ships two:

- `state.first-use` shows browser, route and application in that order.
- `state.unavailable` shows a report page with an empty status, which is not an application count.
- `state.empty` stays an icon. A search miss is already a sentence.

Generation is build-time. The prompts are generic and contain no route, host or owner data. CI does not generate. Each PNG is content-addressed, theme-matched, under 200KB, free of text and EXIF chunks, and at least 3:1 against its panel. A hash mismatch or a failed load uses the fallback icon.

## Page rules

Do not replace a text label with a picture. Decorative icons are `aria-hidden`. An illustration that carries meaning has alt text. The Evidence path is an ordered list: Browser or tunnel, Pierloom route, application. Each step shows the last-scan reading in words. Say that it is not live health. Show the exact upstream only at the Advanced detail level. Keep the first action inside a 390px viewport; Pierloom hides the attention glyph below 480px because the health label is already on the chip. Reduced motion adds no animation. Iconography now lives in Reading and display, beside Sort and group, so the compact header does not grow.

## Another Origin project

Copy the hashed module and the hashed PNGs it names, or keep the module and supply an empty illustration map. Call `resolveVisual` from the project's own renderer. Store the mode the same way as any other presentation preference. Do not send page content to an image service. Do not treat the picture as a new status.

## Expression preferences

`OriginVisualLanguage.expression` is the reusable preference contract. The keys are independent:

- `iconography`: `adaptive`, `icons` or `text`. This is the visual mode above.
- `inlineWords`: `on` or `off`.
- `depth`: `brief`, `standard` or `guided`. Depth changes explanation only. It does not add or remove a fact.
- `density`: `comfortable` or `compact`. Compact tightens space. It does not reduce type size or take a control under 24px.
- `layout`: `grid` or `column`. Column is one readable column. Grid keeps the existing arrangement.

`resolveExpression({ theme, context, explicit, contexts, inferred, consent, defaults, trial })` returns `values`, `sources` and `ignored`. See Contexts, suggestions and trials below. Pierloom passes `inferred: null` and no consent. It does not record behavior.

Theme defaults are the same calm reading in light and dark. A project can pass its own `defaults`. `normalizeExplicit` drops unknown keys and values. `migrateStored` copies a legacy `visualMode` once, and does not copy it again after an expression record exists.

Pierloom stores the version 2 record at `statusPrefs.expression`. The Reading and display panel previews immediately. Save persists. Cancel, and closing the panel without saving, return to the saved record. Restore theme defaults clears explicit choices and per-context choices in the preview; Save confirms it. Compare shows one card both ways and checks that the facts match.

## Inline words

`inlineWords.plan(text)` returns at most one mark per term: application, route, tunnel, last scan, upstream and MCP. Each mark uses a meaning already in the registry. `apply` only decorates elements with `data-expression-prose`. The word itself stays in a text node, and the glyph is `aria-hidden`, 1em, and aligned to the text. Buttons, names, health labels and the assistant transcript are not prose.

## Read aloud

`readAloud.splitSentences`, `localVoices` and `createPlayer` use a speech engine the page supplies. Pierloom passes the browser `speechSynthesis` and keeps only voices with `localService === true`. Text is not sent to a remote voice. Playback starts only from Listen. Pause keeps the sentence index and Resume speaks that sentence again. Hiding the page or rebuilding the cards stops playback and says why. If speech or a local voice is missing, Listen is disabled and the page says "Read aloud is not available in this browser." The player does not read storage and does not subscribe to page events.

## Contexts, suggestions and trials

`resolveExpression` checks, in order: an in-memory trial, an explicit choice for that context, an explicit choice for every context, the context default, then the theme default. The source is `trial`, `explicit-context`, `explicit`, `context-default` or `theme-default`.

- `navigation` defaults to icons, no illustrated words, and brief depth.
- `discovery` defaults to guided depth and may use the state illustrations.
- `explanation` defaults to illustrated words and standard depth.

An inferred value is never copied into the resolved reading. With a valid expression consent receipt it is ignored as `suggestion-only`. Without that receipt it is ignored as `consent-required`.

`suggest` returns frozen suggestions from a fixed rule list. Each one has `id`, `key`, `value`, `context`, `basis` and `reason`. Basis is `content`, `platform`, `feedback` or `vites`. A suggestion is omitted when it would not change the resolved value, and when the same id and basis were dismissed. A different basis for that id can show it again.

`createTrial` changes one value in memory and labels it `trial`. `undo` returns the previous values. There is no timer. `keepSuggestion` writes that one value under `contexts`. `restoreDefaults` clears explicit choices and context choices.

`compare(current, proposed, render)` renders both and reports whether the fact text is equal.

`recordFeedback` stores `clear` and `hard` counts for a context. It does not store text, a time, or a route. `clearFeedback` removes those counts.

The stored record is version 2: `{ version: 2, explicit, contexts, dismissed, feedback }`. `migrateStored` upgrades version 1 and a legacy `visualMode` once. A saved version 2 record is not overwritten by `visualMode`.

## VITES boundary

`expression.vites.accept(payload, now)` checks `source: 'vites'`, `scope: 'expression'`, a non-empty receipt, `issuedAt` and `expiresAt` around `now`, and values that match the schema. A valid payload returns suggestions and provenance. It does not store them and it does not fetch. An invalid payload returns `{ rejected: true, reason }`. Pierloom passes `vites: null`. A consented suggestion is still only a suggestion until the person keeps it. Do not add a profile, a timer, or a model call to fill the inferred map.

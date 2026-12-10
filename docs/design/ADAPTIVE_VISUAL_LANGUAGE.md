# Adaptive visual language

Reusable contract for Origin projects. Pierloom's first use is the Applications workspace. The current module is `status/visual-language.v234-<content-hash>.js`. `v233` stays in the package so a tab that already loaded it keeps working. The module has no Pierloom imports and does not call a model at runtime.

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

`resolveExpression({ theme, explicit, inferred, consent, defaults })` returns `values`, `sources` and `ignored`. A source is `explicit`, `inferred` or `default`. Explicit always wins. An inferred value is used only when `consent` is `{ source: 'vites', scope: 'expression', receipt }` and `receipt` is a non-empty id. Otherwise the inferred value is ignored and listed with reason `consent-required`. Pierloom passes `inferred: null` and no consent. It does not record behavior.

Theme defaults are the same calm reading in light and dark. A project can pass its own `defaults`. `normalizeExplicit` drops unknown keys and values. `migrateStored` copies a legacy `visualMode` once, and does not copy it again after an expression record exists.

Pierloom stores only the explicit map, at `statusPrefs.expression = { version: 1, explicit }`. The Reading and display panel previews immediately. Save persists. Cancel, and closing the panel without saving, return to the saved record. Restore theme defaults clears the explicit map in the preview; Save confirms it.

## Inline words

`inlineWords.plan(text)` returns at most one mark per term: application, route, tunnel, last scan, upstream and MCP. Each mark uses a meaning already in the registry. `apply` only decorates elements with `data-expression-prose`. The word itself stays in a text node, and the glyph is `aria-hidden`, 1em, and aligned to the text. Buttons, names, health labels and the assistant transcript are not prose.

## Read aloud

`readAloud.splitSentences`, `localVoices` and `createPlayer` use a speech engine the page supplies. Pierloom passes the browser `speechSynthesis` and keeps only voices with `localService === true`. Text is not sent to a remote voice. Playback starts only from Listen. Pause keeps the sentence index and Resume speaks that sentence again. Hiding the page or rebuilding the cards stops playback and says why. If speech or a local voice is missing, Listen is disabled and the page says "Read aloud is not available in this browser." The player does not read storage and does not subscribe to page events.

## VITES-ready contract

A future consent-authorized VITES result can be passed as `inferred` with the consent receipt above. The contract does not infer anything itself, does not observe the person, and does not invent a preference. Without that receipt, inference has no effect. Do not add a profile, a timer, or a model call to fill the inferred map.

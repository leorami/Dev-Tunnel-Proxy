# Adaptive visual language

Reusable contract for Origin projects. Pierloom's first use is the Applications workspace. The module is `status/visual-language.v233-<content-hash>.js`. It has no Pierloom imports and does not call a model at runtime.

## Resolve a visual

```javascript
OriginVisualLanguage.resolveVisual(meaning, purpose, theme, mode, { forcedColors: false })
```

- `meaning` is a registry key such as `attention.failing`, `role.mcp`, `state.first-use` or `path.route`.
- `purpose` is `section`, `card`, `navigation`, `transition` or `state`. A purpose the meaning does not allow resolves to text.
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

Do not replace a text label with a picture. Decorative icons are `aria-hidden`. An illustration that carries meaning has alt text. The Evidence path is an ordered list: Browser or tunnel, Pierloom route, application. Each step shows the last-scan reading in words. Say that it is not live health. Show the exact upstream only at the Advanced detail level. Keep the first action inside a 390px viewport; Pierloom hides the attention glyph below 480px because the health label is already on the chip. Reduced motion adds no animation. The control lives in the existing Sort and group disclosure so the compact header does not grow.

## Another Origin project

Copy the hashed module and the hashed PNGs it names, or keep the module and supply an empty illustration map. Call `resolveVisual` from the project's own renderer. Store the mode the same way as any other presentation preference. Do not send page content to an image service. Do not treat the picture as a new status.

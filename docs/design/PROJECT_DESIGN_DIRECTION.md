# Dev Tunnel Proxy — project design direction

**Status:** Source-only adoption of the initial identity from PR #291, refined for the V218 delivered frontend. This does not change application pixels, listeners, routes, credentials or deployment.

## Purpose
Dev Tunnel Proxy makes local services routable and inspectable without pretending they are one application. Status, Health and Reports are the human-facing surfaces. Start with the person's task, not the infrastructure diagram.

## Visual language
Light accent **#2D6CDF**, dark accent **#6AA6FF**, both confirmed in `status/global.css` at V217. Reserve semantic colors for their meaning; accompany every state with readable text. Existing blue signal, navy depth and light paper panels; no invented logo or new raster asset.

## Intelligent minimalism
Show the most important verified observation, freshness and available action first. Historical reports must not imply live health, and unknown or unavailable evidence must not look like success. Keep detail available through progressive disclosure. Stable, consistent control positions, spacing and component hierarchy reduce effort. Use purposeful icons with accessible names, predictable focus and readable contrast; preserve essential information at mobile widths. Do not hide necessary warnings, disable a legitimate action without explanation, or make nonfunctional controls look interactive. Avoid static clutter, duplicate cards and gratuitous decoration. Adapt detail to the task while preserving agency.

## Acceptance
Independent Engineer-first actual owner journeys, source-bound original desktop/mobile pixels and CTO visual inspection are required for changed UI. Synthetic previews are explicitly distinct from live verification. This document is not a UI change or acceptance verdict. No new framework, branding asset or cosmetic sprint is implied.

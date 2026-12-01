# Monitoring settings component — independent source candidate

This is the next implementable part of the owner-approved Settings experience, not a new navigation destination or deployed change. The V230 primary is still active. Do not mount this component in its branch or replace any current UI during that assignment.

## Information architecture and truth

- Monitoring is a preference, not evidence that a scanner is currently running. The existing authenticated GET may return defaults even when the underlying file cannot be read; label its result **Reported configuration**, never "Active", "Live" or "Verified saved file". Only a valid two-field response unlocks editing.
- The current POST returns a settings echo and restart-required instruction. Require a matching echo before saying **Saved · restart required**. Never perform a restart, reload, background scan or command from this component. No new authority.
- An invalid draft is non-submittable, including scripted submit events; explicit defaults remain a draft. Discard restores the last reported values. Failed or ambiguous save preserves the draft and requires an explicit read before retry. Do not imply that a read proving matching values proves the earlier POST or running state.
- Existing server behavior is not compare-and-set; cross-tab concurrent writes are not yet prevented. No claim of actual runtime state, atomic persistence or automatic recovery.

## Integration boundary (after authentic V230 RETURNED)

The current V230 source at 4af2b889f898597fde3df1cf86041840424b6025 still has #autoScanSubcard and the old auto-scan functions. Replace only that card's internal legacy markup/handlers with a single mount of the new component, using the existing host-generated same-origin settings/auto-scan URL. Remove old load/save listeners rather than running two editors. Retain Settings disclosure, notification and route workflows, theme and focus behavior. Do not expose Settings as a new route without a separate genuine authenticated boundary.

Use a versioned content-addressed JS asset (or fold the component into the newly content-addressed shared asset after integration), preserving old assets for open tabs. The current V230 package tracks three workspace documents and only common CSS/JS. Explicitly include the new asset in tracked-byte stage, safe installer and inverse proof; do not ship an untracked script or modify immutable old assets. Reconcile both test-lane entries with PR #319 public entry and V230. The public welcome/login packaging expansion remains separate.

No additional endpoint, credential, local listener, bridge activation, owner action or permission. Confirm server-side validation and read-vs-default distinction in a later safely integrated backend change. A client-side guard is not authorization.

## Acceptance

The component browser tests use the actual old markup/handler on RED and the actual new JS mounted on a synthetic fixture on GREEN. This is not the installed workspace. Require exact source-bound original component pixels and real interaction tests; then rerun actual integrated Status journeys on desktop/compact light/dark, keyboard, uncertain save, existing Settings notifications and Calliope, real service read/authorization, and full release packaging before any owner UAT. Do not use synthetic fixture data to certify a real owner session.

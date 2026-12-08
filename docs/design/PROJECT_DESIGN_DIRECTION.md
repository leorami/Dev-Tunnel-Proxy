# Pierloom — living design bible and owner-approved experience direction

**Status:** owner explicitly approved the rendered/clickable experience direction on November 30, 2026 ("i love the ui and experience. keep running with it, please, while Engineer-I continues working"). The approved reference is the self-contained design-review artifact delivered in the owner conversation, SHA-256 `3c26d4f818d12af89666d76f32aa8ba445365a66638ea406b0d8aec9ad3d20b6`, recorded in #271/7295371971. This is design-direction approval, not owner UAT, deployed behavior, authorization for a new release or permission to activate services. The prototype was synthetic and offline; 86/86 prototype browser assertions, 30 original prototype captures, no real model/provider or owner data. Keep reference fidelity while implementing against the actual source and constraints.

## Purpose

Dev Tunnel Proxy makes local services routable and inspectable without pretending they are one application. Human intention comes first: understand the workspace, manage infrastructure deliberately, and investigate with Calliope. An application is the primary object; its routes, config, upstreams and integrations are progressively disclosed. Design for a technically literate person who does not want to spend their day administering infrastructure.

## Approved information architecture

| Experience | Existing entry / transition | Core experience and guard |
| --- | --- | --- |
| Applications | /status, preserve alias | Workspace home, attention-first with user-selected order, exact owned child and required integration evidence, search across inventory, same-origin Open, contextual Diagnose; no inferred application health |
| Health | /health | Separate current observed proxy response from historical scan and target coverage; real timestamps; unknown/unavailable explicit |
| Reports | /reports | Historical catalog, comparison of like-for-like observations, available evidence and retention preview; no causality or new delete rights inferred |
| Routes & configuration | /dashboard/ and existing route actions | Consolidate tools into a task-oriented workspace; draft, conflict review, exact provenance and explicit reversible authorized apply only where actual service permits |
| Connections | existing tunnel/transport facts, candidate surface | Local/tunnel and required MCP route evidence distinct, private agent channel clearly unavailable until enrolled and qualified; no new provider/Signal action implied |
| Settings | existing Status disclosures, candidate dedicated surface | Clear monitoring, notifications, appearance and authority boundaries; don't expose disabled or unsupported mutations as active |
| Calliope | existing drawer + candidate full workspace | Persistent contextual read-only assistance, source/time, uncertainty, per-request consent; no background model execution or repair from chat |
| Welcome / sign-in | / and existing login | Separate public shell; no private data or private route discovery, retain exact authentication/redirect and same-origin boundaries |

Preserve every authorized existing workflow and URL, not just screenshots of the happy path. Do not replace functional pages with the demo's scripted data, fictional names, simulated consent, sample login or fake buttons. Introduce new navigation destinations only when they are backed by the actual authenticated source and meaningful behavior. Keep old routes as aliases during a qualified migration. A shared design system and coherent desktop rail/compact navigation are the destination; incremental source changes may keep the legacy header temporarily. The owner approved the vision, not each future capability's activation.

## Visual language

Preserve existing brand geometry, light accent **#2D6CDF**, dark accent **#6AA6FF**, navy depth and light paper panels. Reference: calm workspace rail, legible hierarchy, generous yet compact cards, explicit text labels, restrained borders and shadows. Use semantic colors only for real observations, with redundant text. No invented logo or dependency on external assets. Keep meaningful content within a 320px viewport; 390px and desktop are primary review sizes. Maintain keyboard and screen reader semantics, focus visibility, reduced motion, readable contrast, and stable control placement. Avoid masonry that overrides the user's chosen semantic order. Do not manufacture fake live progress, animated health or unnecessary dashboard clutter.

## First independently implemented Applications slice

On isolated CTO draft #314 from frozen V229 base `b379bfcee744a9f6684d4d35d3e044eaac5c0429`, preserve current V225 shared immutable assets and auth/route/action boundaries. Browser tests-first `195444d2de5c03d112e4c2582d792e44377dacf5`; actual Status document `2892d2b0e8d6e2f4baf10d5ed75f6099c06e977e` (blob `5f022c10811e0e2fa604e7dc7295b894fe266b27`). Adapted exact-source renderer reproduced target-filter no-match and absent collapsed MCP evidence before implementation. Source now renders typed owned integration evidence at first glance, exact target/status filters including child paths, separated target readings, clear search, explicit stale/unknown scan evidence, accessible named controls, stable attention order, compact card layout, and generation-fenced asynchronous rendering. No new API, authority, feature activation, service, route removal or mutation. Existing configuration-group fallback and technical controls remain. This is the first real source implementation slice, not the complete approved shell or released product. Exact hosted RED/GREEN and actual synthetic/native owner pixel gates must be reconciled; no full visual acceptance from source or prototype.

## Acceptance and sequencing

1. Carry the actual approved reference forward, not a restyle reset. Reconcile isolated source changes after genuine primary V229 RETURNED/STOPPED; do not interrupt or widen that assignment.
2. Deliver coherent meaningful verticals: Applications/Health with honest evidence; Reports/Routes review and supported operations; Connections/Settings with explicit boundaries; contextual and full Calliope. Preserve functional and security tests, new RED-first interaction regressions, and exact source-bound safe browser screenshots with light/dark, desktop/mobile, empty/unavailable/stale, and actual user journeys. No new infrastructure needed merely to match the prototype.
3. Engineer verifies canonical owner journeys before CTO independent original-pixel and code review. Synthetic prototype or intercepted fixture PNGs do not certify owner data, live session or private runtime. Use approved private original-byte transport for real private screenshots; if unavailable, record the blocker and hold owner UAT. Exact supported scoped development gates, full applicable release suite and separate live authority remain mandatory.

Historical design foundation: PR #291, V218 source-only adoption of the project identity. The above refines, not erases, that visual language. No private Origin material or owner artifacts are reproduced in this public repository.

## Pierloom identity and adaptive interaction (2026-12-07)

The owner approved the Pierloom name and initial mark in conversation and asked for an experience spanning novice to expert: Automator-like simplicity, AppleScript-like extensibility, Xcode-like sophistication. See [brand foundation](../brand/BRAND.md). This supersedes only the earlier no-new-logo direction; preserve approved application-first IA and actual source/evidence boundaries. Pierloom is the software workspace, Calliope its companion. Trajectory serves software and non-software product collaboration; Pierloom specializes in software routing, access and observability.

One product, one evidence model, three optional presentation preferences: **Essentials** (open, understand, share), **Builder** (connect and manage), **Advanced** (exact route/config/transport evidence). Never infer skill from identity or change authorization with a presentation preference. All levels retain visible critical warnings, freshness, uncertainty and deliberate consent. Use plain-language action labels with expandable exact technical values, not hidden failures. No simulated sharing controls, auto-install, automatic repair, or fabricated live state. Preserve human-selected preferences without making a user pick a permanent persona at onboarding.

### First task-oriented vertical: Connect an application

Actual qualified source `73e8353a84110d58543c1ceef3c63442d665142f`, Dashboard blob `af426db633ddce4117220735c4c98f87c98ba81d`: the existing Create Route dialog checks Install now by default. Existing API accepts explicit options.install true; it also has a legitimate no-install preview. The design lane directly replaces the accidental-mutation default with Review connection, a server-reported non-install preview and a separate explicit installation choice bound to the exact unchanged draft. Any form/preset edit, modal close or late preview invalidates consent. In-flight install is single-use per review; ambiguous install blocks same-page retry and asks for route inspection. Server auth, policy, route validation and rollout authority are unchanged; this UI is not a permission boundary, sharing switch, transaction proof or server-issued capability ticket.

The staged review must communicate: which path, which running address, that nothing has been installed, and possible exposure through the existing tunnel. Server installation response is configuration evidence, not route reachability. Keep existing download, presets and underlying technical controls. The next coherent design integration may add a framework-aware guided first-run journey, a more compact responsive dialog with accessible focus recovery, and actual connection evidence, without changing networking or shipping a parallel app. Confirm against real supported API behavior before presenting a sharing choice as an enforceable feature.

### Designer-I coordination boundary

A separate Designer-I assignment, if an actual authorized provider is available, owns non-runtime design review only: evaluate the existing approved adaptive prototype and this connection review against first-run, existing-app, conflict, inaccessible-upstream, uncertain-install, keyboard and 320px mobile journeys; provide one implementation-ready accessibility and IA handoff in this PR. No competing dashboard implementation, no new runtime, no changes to V236 source or owner data. CTO owns integration choices; Engineer-I owns subsequent integrated application verification. No separate agent start is claimed.

Acceptance: source-only review tests execute exact collector and handlers with synthetic DOM and stubbed transport; additionally require the project's real browser suite, original source-bound desktop/mobile/theme pixels, meaningful keyboard interaction, and exact workspace package/inverse regeneration before any release. Synthetic offline examples are not live application evidence.

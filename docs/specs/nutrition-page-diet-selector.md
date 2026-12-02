# Direct person diet selection on Nutrition / Track

## Approval and objective

The owner approved selecting a diet directly on the Nutrition page, then explicitly requested the same change in the apps. Make the existing person-to-diet assignment discoverable without opening People/Edit. The initial approval covered implementation and local verification. The owner subsequently explicitly authorized pushing the changes and publishing the web/API to GHCR end-to-end. Prepare the next unused beta (.181), retaining the existing exact-tag/manual-test, security and protected-environment gates. Live deployment and device operation remain unauthorized. The published beta.180 is immutable and does not contain this feature.

## Acceptance criteria

1. Web Nutrition displays a labelled Diet selector beside the selected person. The production Flutter Track screen exposes the equivalent control for Android/iOS, sharing the same app implementation. Choose any available same-account diet or None; changing the choice saves immediately, with saving/saved/error feedback. No People editor detour is required.
2. Use the existing person-profile update API and existing client cache/refresh flows. Preserve ALL unrelated profile demographics, goals and nutrient targets, including nulls/zeroes. No backend endpoint/schema, nutrition calculation or dietary-profile editing changes. The separate recipe-filter diet selection remains independent; the existing web Diets manager is retained.
3. Bind writes to the selected person's loaded complete profile snapshot and its opaque revision. Submit expectedRevision; never refetch immediately before applying an old draft to bypass conflict detection. No revision/support => clearly unavailable rather than an unconditional full-profile overwrite. Use existing scope checks on mobile (profiles:write plus dietary:read); no stored key/credential changes.
4. Disable assignment while its data/choices are loading, unavailable or saving. Preserve a currently linked but missing diet as an unavailable option rather than silently selecting None. Handle no person/no diet choices without a write. None remains usable with an empty successfully loaded diet list.
5. Only server-confirmed assignments change saved dietary guidance; never optimistically claim saved success on errors. Retain a failed choice for explicit retry, with a visible error. On 409/conflict block further writes and offer explicit reload/review; no silent retry. An uncertain result must be reread before another write.
6. Switching people (including while a save is pending) immediately binds the control and feedback to the new person. A delayed old request cannot reassign or show success/errors against the newly selected person. After confirmed success the dashboard's saved diet/limits and subsequent reloads reflect the server association; personal targets and food-log snapshots are unchanged.

## Affected systems and plan

- Web: Nutrition route, a small selector component if needed for person-scoped state, focused UI/cache regressions; existing update hook/adapter reused.
- Apps: production Flutter live Track, existing profile-diet helper, focused widget/API regressions as necessary. Preserve all pre-existing PhoneApps work and do not alter the copied API kit: the wire contract does not change.
- Document implemented behavior in docs/PROJECT.md, the app README and paired feature specs. No architecture decision, dependency or test-policy change is intended.
- Check applicable engineering workflows: spec-driven development, TDD, incremental implementation, source-driven discovery and independent review. Opencode skill files were not found in this environment; apply their required repository practices directly. CodeGraph is uninitialized, so use targeted source/caller inspection.

## Verification

Write and run focused failing tests before implementation, then verify assign/change/clear, full payload preservation plus expectedRevision, pending/error/conflict/reload, missing/loading diet data, and person-switch isolation. Run related web tests, TypeScript and lint; app formatting, analysis and focused/full Flutter tests with the pinned SDK. Perform browser layout/interaction verification with synthetic data only when available. A widget/browser fixture is not a deployed-server or physical-device test. Record exact executed checks and any limitations below.

## Open questions

None blocking. “Apps” means the existing production Flutter client on its supported platforms, not the test-only demo widgets. No new API or APK installation is required by this request.

## Implementation / evidence

Web implementation uses the existing full-profile mutation hook and React Query invalidation. The selector retains person-scoped editor snapshots, pending locks and recovery state across person changes; this is transient UI state, not an alternative domain cache. A review identified three races: returning to a conflicted person could clear a component-local reload block; a newer profile received during saving could be ignored afterward; consecutive confirmed saves before the list refetch finishes could expose an ancestral cached revision. All three were reproduced with focused failing tests before correction. Reconciliation remembers superseded opaque revision equality tokens until current server state is observed; it never parses revisions, rebases a failed draft, or rolls a confirmed response back to the pre-write cache. Independent final review found the three issues addressed and no further concrete web defects.

### Executed checks

- Initial route regression failed because no Diet selector existed; the new component suite also failed its missing-module import. Focused route/component coverage now passes **24 tests**, including full null/zero payload preservation, readonly-field exclusion, loaded expectedRevision, change/assign/None, missing/empty/loading/failed choices, unsupported revisions, no person, definite errors/retry, 409/uncertain reload, switch-away/back pending and failed state, late success/error isolation, and all three ordering regressions.
- Full web suite: **76 files / 666 tests pass** (`npm test -- --maxWorkers=4`). TypeScript (`npx tsc --noEmit --incremental false`) and changed-file ESLint pass. Full lint passes with three unrelated pre-existing warnings. Immutable `npm run build:web` passes; no version bump, backend inventory, wire contract, copied kit or dependency change is involved.
- Production Flutter Track counterpart implemented in PhoneApps; see its paired `docs/specs/nutrition-page-diet-selector.md`. Initial focused control tests failed (23 expected missing-control failures); focused selector coverage passes 29 cases, related selector/API/live/refresh batch 52, full app suite **102**. The parent independently reran all 102 tests and Flutter analysis successfully with the pinned SDK; formatting checks 59 files unchanged. Independent app review found no additional concrete defects and independently reran all 29 selector cases successfully. Its existing offline copied-kit verification passes; the older copied runtime-source pin was not silently rewritten, since this UI feature changes no contract. The upstream strict kit check also passes separately.
- Synthetic-only real Chromium exercises the actual NutritionPage source, real controls/styles/hooks/cache and an in-memory synthetic ApiClient; only Next navigation/link are stubbed. Desktop and 390px checks cover keyboard selection, saving, clearing, person switching, target preservation, saved guidance, error/reload and response ordering. The final-source browser rerun passed **18/18 checks** with zero browser exceptions and matching before/after source receipts. Private screenshots/report: `/tmp/diet-selector-browser.ycfA3jjx/RESULTS.md`. The consecutive-save/ancestral-cache case is covered by executable React Query regression tests and source review, not independently by that browser smoke. No deployed backend, live data, credentials or physical device were used.

### Limitations / handoff

The new selector and its conflict/reload feedback fit a 390px viewport. Browser inspection exposed existing overflow in the unchanged page header actions and PeriodSelector/date group (roughly 860px page scroll width); those surrounding controls were not refactored under this feature. No new APK, Android/iOS device test or live-service restart is claimed. The feature is not part of the immutable beta.180 tag. Owner-authorized source pushes and the beta.181 GHCR publication are now in progress; do not infer publication from a local build or PR merge. The earlier owner's manual-test confirmation covered beta.180 before this feature, so a separate truthful confirmation is required for the corrected next candidate.

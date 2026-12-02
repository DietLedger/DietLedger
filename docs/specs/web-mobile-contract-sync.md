# Web/mobile contract synchronization

Status: the initial six targeted fixes were implemented and verified, then a broader independent audit found additional reachable failures. The current candidate and authoritative follow-up acceptance/verification are in `web-mobile-sync-followup.md`. Work remains on local `fix/web-mobile-sync` branches; deployment, publication and remote merges are not authorized.

## Objective and user value

A person can use DietLedger web and the PhoneApps Flutter client against the same Go/PostgreSQL instance without losing saved nutrition targets, applying another person's diet, misreading custom nutrition, or destroying structured recipe instructions. Both repositories ship the same source-verified API handoff.

## Baselines and assumptions

- DietLedger main `bb875cb` has scoped personal keys. Existing reviewed candidate `83285f5` (`mobileapichanges`) adds the optional owned person/diet association and migration 000038. Use that candidate as the implementation baseline rather than reimplementing it; review and verify its existing behavior.
- PhoneApps `1526cbd` (`mvp`) already supports the additive association, omission/null distinction and scoped read-back. Preserve compatibility with scoped-key servers lacking association support.
- Go/PostgreSQL remain authoritative. No background synchronization service, offline store, new scopes, formulas, historical-log rewrite, credential changes or administration features.
- Named OpenCode workflow skills were searched for but are unavailable in the local configured skill directories. Follow the repository's explicit spec/TDD/incremental implementation/review requirements.

## Acceptance criteria

1. PhoneApps decodes `customNutrition.nutrients` with the wrapper's `basis: recipeTotal` and `missingNutrients`; custom totals replace ingredient totals, known zeros remain known, and missing facts remain unknown. A 1,200 kcal, four-serving custom recipe logged as 1.5 servings produces a 450 kcal consumed snapshot. Malformed/unsupported custom nutrition fails closed rather than falling back to ingredients.
2. PhoneApps never enables plan logging for entirely unknown nutrition, including ingredientless recipes and unreported nonrecipe rows. Known partial facts may be logged with an incomplete notice; explicit known zero nutrition remains distinct and permitted. API write guards also prevent an empty plan-derived snapshot from bypassing UI admission. No change to intentional manual logging or the existing backend unknown/zero persistence gap (#11).
3. Web person editing exposes all existing optional nutrition targets and diet assignment in the existing editor, preserves nonedited full-PUT fields, and clears only explicitly blanked optional values. Renaming a phone-configured person does not clear their targets. Reuse existing units, validation and calorie precedence.
4. Web Nutrition resolves diet from the selected person's saved `dietaryProfileId`, switches goals and diet together, shows saved targets without diary entries, labels personal targets separately from diet limits, and never substitutes a global/transient diet for an unassigned/unavailable one. Apply this to badges, daily alerts and nutrition dashboard export. Recipe filtering stays independent; compliance report is not expanded.
5. PhoneApps renders supported legacy instruction arrays and structured steps/groups as readable instructions. Metadata-only edits preserve the original serialized content. Structured content must not be edited through a raw JSON/plain-text field: either preserve structure through a proper editor or make structured instructions read-only with a clear notice. Existing plain-text instructions stay editable. Unsupported/malformed structured-looking content is preserved, not silently normalized away.
6. DietLedger's kit generator models the scope-dependent `personProfileResponse` wrapper and omission/null semantics, pins candidate 83285f5, and regenerates wire markdown/JSON, operations, scope docs and ZIP reproducibly. PhoneApps replaces its copied kit byte-for-byte from that archive and records upstream revision and SHA-256. Add a lightweight reproducible freshness check using existing tooling, without a network dependency in normal tests.
7. Both repos document the supported pairing, older-server behavior, verification evidence and remaining release gates. No claim of actual deployment, physical device certification or full deferred-feature parity.

## Affected systems/files

- DietLedger existing profile types/API/hooks; People editor, person cards, Nutrition dashboard and its export inputs; regression tests.
- Existing candidate Go person/diet model, handlers, persistence, migration and tests (reuse unless verification identifies a defect).
- `scripts/build-sync-api-kit.py`, focused generator tests, `docs/sync-api/`, `download/dietledger-sync-api-agent-kit.zip` and handoff documentation.
- PhoneApps `app/lib/live/api.dart`, plan logging/form UI, recipe instruction viewer/editor, focused HTTP/widget regressions, live integration documentation and copied agent kit.

## Verification strategy

- Failing-test-first for client decoding/admission, web preservation/diet switching, and generator wrapper coverage. Record RED then GREEN with focused checks before broader suites.
- Full Flutter analysis/tests with pinned Flutter 3.35.7 if obtainable; otherwise explicitly report tooling block rather than implying test passage. Web focused/full Vitest, TypeScript/lint and build checks as appropriate.
- Run Go profile-diet/scoped-key and broader tests only on a fresh disposable PostgreSQL fixture, never application data. Review migration/ownership semantics and older-key redaction.
- Rebuild/check the handoff twice for deterministic output and compare all copied kit bytes and digest.
- Attempt isolated browser/HTTP cross-client checks when tooling permits; no access to live installations or devices is implied. Verify target edit round trips, person switching, custom-recipe consumed snapshots, and scope/unsupported-server denials using synthetic data.

## Documentation updates

Update the existing person-target/diet spec's status, applicable product/domain documentation, handoff spec and both repos' live compatibility/verification notes. Architecture remains unchanged. Update testing strategy only if introducing a new lasting verification requirement.

## Initial-slice implementation and verification evidence (historical)

This records the earlier six-finding slice, not the final source snapshot or proof that every connected workflow was correct. Its commit-only pin, twelve-file archive digest, counts and earlier no-Go-change review were superseded by the follow-up's exact backend source inventory and expanded regression coverage. See `web-mobile-sync-followup.md` for current results.


- PhoneApps custom nutrition now validates the wrapper and reads the nested fifteen nutrient facts with outer missing metadata; source-shaped failing tests demonstrated the original empty override/incorrect consumed snapshot. Unknown plan nutrition is blocked in the selector, form and API write boundary; partial facts are labeled incomplete and explicit known zeros remain usable.
- Web People exposes the existing ten non-calorie nutrient targets and diet selector, preserves other full-PUT values and clears explicitly blanked inputs. Nutrition uses saved per-person assignment, suppresses cached diet guidance during pending/error reads, and displays daily, per-current-recipe-serving and per-1,000-kcal limits separately. Failing-first regressions covered rename/preservation, explicit clear, person switching, no diary, unavailable/refetching diets and export context.
- Structured phone instructions render readable legacy arrays and steps/groups (including omitted optional groups). Recognized and unsupported structured-looking data are read-only with a web-edit notice; metadata-only saves retain the exact raw string, including whitespace. Failing-first widget and parser checks cover the original raw JSON/destructive editor and the optional-group edge case.
- The strict handoff pin is `83285f5efb8460327bce1eeba52d4999e87457f2`; no Go source changes were needed beyond that reviewed candidate. Generated profile response semantics are source-derived. ZIP SHA-256 is `6c01e30e6b7ed84a0c84e76bf699304d6eca70dd15e335179a0d151f3fe1fdc5`; all twelve PhoneApps kit files match. Both CI workflows now check their reviewed contract artifacts offline.
- Go 1.27.4: focused profile-diet/personal-key tests passed, then `go test -p 1 -count=1 -timeout=240s ./...` passed (96.169 s) and `go vet ./...` passed on a fresh loopback PostgreSQL 17.12 tmpfs fixture. The first broad attempt correctly refused four seed-security tests because the fixture database name lacked the mandatory `sec_` prefix; a separate correctly named disposable database was created and the full suite rerun successfully. No application database was used.
- Web: full Vitest suite **71 files / 580 tests passed**; TypeScript and production `npm run build:web` passed. Lint has zero errors and three pre-existing warnings in unrelated files (two cookbook verification artifacts and Recipes navigation); no unrelated cleanup was performed. Production fonts fetched normally; no build substitution was needed.
- PhoneApps: pinned Flutter **3.35.7**, Dart **3.9.2**; format check passed on all 55 Dart files, analyzer reported no issues, full Flutter suite **64 tests passed**. Generator Python suite **9 tests**, copied-kit verifier suite **8 tests**, strict freshness, exact archive comparison, deterministic generation and workflow YAML parsing passed.
- Disposable runtime: actual production Dart `SyncApi`/`HttpsTransport` through trusted fixture HTTPS → built Next → Go → fresh PostgreSQL passed discovery, target/diet save/clear/reassignment, known-zero/missing custom nutrition, a persisted **450 kcal** consumed snapshot, unknown-plan refusal and structured-instruction preservation. Existing HTTPS transport checks also passed scope denial, TLS hostname/trust rejection and immediate revocation. No TLS bypass was used.
- Chromium used the actual login form against the same fixture via explicitly enabled loopback HTTP (not HTTPS browser certification). Renaming the phone-configured person, reopening its editor and opening Nutrition preserved its targets and diet; switching to an unassigned person inherited neither. Before key revocation, a second production Dart `profileEditFields()`/`profiles()` read confirmed the web-renamed name, 77 g protein, 1,550 mg sodium, 28 g fiber and the same assigned diet. This closes both phone→web and web→phone persisted readback, not merely mocked payload equality. The runtime is disposable evidence, not a live-service deployment or mobile-device test. Its API/database ports remained private, and fixture containers/network/browser were removed afterward.
- Independent final code review found no introduced defects or unmet acceptance in the inspected changes. Neither repository was committed, pushed, merged to remote main or released by this work.

## Open questions / excluded work

No product questions are needed for the audited fixes. Account wipe/deletion, community lifecycle, full parity and the acknowledged food-log missing-versus-zero schema gap remain separate work. Runtime deployment and main-branch merges are separate handoffs.

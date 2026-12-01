# Go Sync API client handoff

## Objective and scope

Give a developer (or coding agent) in a separate repository enough information to build an Android or iOS client against the existing DietLedger Go HTTP service. Document current behavior, not a new public API version. Scope is Go routes, their wire contracts and workflows, and development/quality gates. No frontend GUI integration or automation, server behavior changes, new authentication scheme, deployment, or release publication.

## Acceptance criteria

- Record the reviewed backend revision. Inventory every intentionally exposed Go route/method, including admin, public, optional-auth, compatibility aliases, and explicitly disabled operations. Do not present accidental router fallthroughs as supported contracts.
- For each operation provide access, inputs, response shape/status, and an implementation reference. Supply backend wire declarations and workflow guidance for nuanced contracts, including session rotation, transport/security, recipe packages, nutrition units, and missing sync capabilities.
- Provide a standalone ZIP with a root `AGENTS.md`, instructions for starting a new repository, implementation stages and exit gates, and machine-readable operation inventory. Include no credentials, database contents, frontend code or frontend automation. Document a reproducible archive build.
- Verify coverage against Go route registrations, verify links and archive contents/freshness, and state what has and has not been runtime checked. Do not claim end-device or live-stack verification without running it.

## Ownership and assumptions

The Go API and PostgreSQL remain authoritative. Native apps consume HTTPS `/api` with operator-configured ingress and the current cookie/Bearer contract; they do not talk directly to PostgreSQL. “Feature complete” means the implemented Go HTTP surface; features implemented elsewhere or not exposed by Go are not promised. The archive is a repository download, not a GitHub release asset.

## Files and verification

Maintain the entry point and handoff in `docs/sync-api/`, surface it from repository documentation, and package it under `download/`. The archive builder checks the operation catalog against registrations, pins the candidate Go source, models embedded response DTOs, and supports a strict freshness check. Focused standard-library Python tests cover profile wrapper scope/null behavior, embedding and operation shapes. PhoneApps has an offline verifier that reconstructs the archive from its copied kit and checks pinned provenance; it can additionally compare an upstream archive. This is documentation and packaging only; no product behavior change. Verification is static contract inspection plus executable packaging checks, not modification of the server's test policy.

## Open questions

The Android stack, UX feature prioritization, and target deployment belong to the separate client repository and its human-approved spec. Scoped personal-key authentication is now specified and implemented separately; any additional authentication or offline delta protocol change requires its own backend spec and approval.

## Follow-up source-inventory policy

The current `web-mobile-sync-followup.md` candidate is based on the real commit below but contains authorized, initially uncommitted Go work. The base commit is historical context, not an assertion that the dirty working tree equals it. `docs/sync-api/backend-source.json` is the separate reviewed file-name→SHA-256 inventory; its deterministic map digest is included as `backendSourceSha256` in both machine catalogs and PhoneApps provenance. Normal generation and `--check` must validate its format, self-hash, exact approved base commit, availability of that real commit, and actual current inventory; they fail on changed/missing/extra source, without approving it. Explicit mutually exclusive `--review-backend-source` writes only the manifest after human review; generation and checking remain separate actions.

Inventory covers Git-tracked and nonignored untracked `sync-server` files, root physical Go files, all physical migration files, and module files, including ignored compiler/embed inputs; reject unsafe paths and symlinks. Do not sweep ignored private environment files or build binaries into the inventory. Canonical source hash is SHA-256 over UTF-8 JSON of the sorted file-name→digest mapping with separators `(',', ':')`; no timestamps or absolute paths. The deterministic archive includes this manifest, and the copied-kit verifier checks its self-hash/base, both catalog fingerprints, provenance and exact deterministic archive digest offline. These pins detect local drift, not automatic upstream changes, runtime identity or signatures. Focused source/adapter/handler tests supplement static catalog registration checks; the catalog cannot prove all nested routing.

Profile responses supply opaque `revision`; optional `expectedRevision` on PUT detects stale drafts with `409`/`profile_conflict`, while older servers or omitted preconditions are not conflict-protected. The machine catalog keeps the session custom-food share 404 separate from the key-specific owner-success response. Workflow guidance captures custom-food basis, full consumed snapshots and canonical instruction-array ordering; it does not certify old client behavior.

Final review, generation, copied-kit provenance and exact archive digest await the backend and Go regression work to stabilize; do not interpret the historical evidence below as certification of the new candidate.

## Historical handoff evidence (pre-follow-up)

The reviewed source snapshot was `83285f5efb8460327bce1eeba52d4999e87457f2` (candidate, not a release). The route inventory records 182 method/path operations (including aliases and unavailable operations), matched to all 68 Go registrations; the refreshed ZIP contains 117 source-derived wire declarations in 12 files and no application code. Profile operations return the scope-dependent `personProfileResponse`, embedding `PersonProfile` while keeping its `json:"-"` diet field hidden outside this response. For authorized callers `dietaryProfileId` is string or explicit null; unauthorized scoped callers omit it. Recipe instruction strings containing plain text, legacy step arrays or structured objects, and preservation guidance are in the workflow contract. Nested dispatch, statuses and workflow details are source-reviewed; static checks do not prove runtime behavior.

Regenerate with `python3 scripts/build-sync-api-kit.py`; run generator tests with `python3 -m unittest scripts.test_build_sync_api_kit -v`; require strict freshness via `python3 scripts/build-sync-api-kit.py --check`; verify `unzip -t download/dietledger-sync-api-agent-kit.zip` and `git diff --check`. PhoneApps offline verification: `python3 tool/verify_sync_api_kit.py`, optionally `--archive /path/to/dietledger-sync-api-agent-kit.zip`. No Go/DB stack, device tests, deployment, or publication is part of this handoff. A consuming client must verify its chosen workflows against an approved HTTPS test instance before shipping.

### Synchronization evidence

- RED: `python3 -m unittest scripts.test_build_sync_api_kit -v` reproduced the absent response DTO, missing embedded fields, stale operation shapes and stale pin before implementation. Additional focused RED checks caught missing double-pointer documentation and platform-dependent ZIP metadata. The initial strict builder check rejected Go drift from the older pin; that guard was retained, not bypassed.
- GREEN: the same generator command passes 9 tests. PhoneApps `python3 -m unittest discover -s tool -p 'test_verify_sync_api_kit.py' -v` went from missing-checker failures to 8 passing tests, including changed/missing/extra bytes, wrong revision/archive, symlinks and platform-independent reconstruction.
- Two complete generations matched byte-for-byte for the ZIP, generated wire markdown and scope markdown; the ZIP includes both regenerated JSON catalogs. Strict `--check`, `unzip -t`, both repositories' `git diff --check`, and PhoneApps offline reconstruction plus exact `--archive` comparison passed. All 12 copied files equal the final archive members. Source inspection and `git diff 83285f5 -- sync-server` confirm no Go changes in this slice.
- Archive SHA-256: `6c01e30e6b7ed84a0c84e76bf699304d6eca70dd15e335179a0d151f3fe1fdc5`. PhoneApps pins this digest and the full upstream revision in `docs/sync-api-kit-provenance.json`.
- The read-only DietLedger CI `sync-api-contract` job runs generator regression tests and strict archive freshness with the pinned source history available. PhoneApps CI verifies its copied digest offline. These are offline/source/packaging checks only; runtime interoperability evidence belongs to `web-mobile-contract-sync.md`, and physical device checks, deployment and release approval remain separate gates.

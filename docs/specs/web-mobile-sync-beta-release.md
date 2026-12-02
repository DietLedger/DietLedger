# Web/mobile synchronization beta publication

> **Current follow-up:** beta.179 reached the protected image job but failed the API OpenSSL scan before any push or release asset publication. Its tag remains immutable. The owner-authorized fix and corrected beta.180 candidate are tracked in `security-owned-openssl-patch.md`; the reviewed inventory/kit changes only because `sync-server/Dockerfile` changes. The PhoneApps continuation prompt carries the corrected pins and requires refreshing the companion copy without discarding its application work. The records below describe beta.179, not a published release.

## Objective and authorization

The owner requested building, pushing and publishing the next DietLedger beta on GitHub after the completed web/mobile follow-up repairs. This authorizes ordinary local commits and the normal release path; it does not authorize force-updates, remote settings changes, a live installation deployment, live-data operations, or operating a physical device. PhoneApps work remains preserved for a separate update/build/push handoff.

## Candidate and scope

- Next candidate: `1.0.0-beta.179`, following remote `v1.0.0-beta.178`.
- Existing local branch: `fix/web-mobile-sync`, descended from the current remote default branch through `83285f5`.
- Governing behavior and completed verification: `web-mobile-sync-followup.md`.
- Reviewed backend source SHA-256: `9b45e1c73be7583f1c78d729c85e9aea034c7a11ac076c2a128da17f133ce9b3`.
- API kit archive SHA-256: `2c074c9709a0afb431d1baba1b62526c92b687472306a3eddbec472d7d9f19fd`.
- No new product behavior, backend source changes, package dependencies or release-pipeline changes. The root lockfile resolves the critical transitive `cross-spawn` audit advisory from 7.0.6 to 7.1.2; `package.json` is unchanged. Preserve the exact reviewed kit and PhoneApps pairing.

## Acceptance and verification

1. Preserve and commit the completed repairs in logical groups; bump package/lockfile and unreleased manifest versions together.
2. Recheck release contracts, strict source/kit freshness, and build/load both local application images with `npm run docker:build:local`. This does not start or recreate services.
3. With valid GitHub authentication and truthful owner manual/security confirmations, use the existing protected release workflow on the exact `v1.0.0-beta.179` tag whose commit is on the default branch. Use normal non-force updates only. Do not bypass branch protection, environment approvals, scans, runtime-install checks or anonymous digest-pull gates.
4. Publication is complete only when the hosted run succeeds and the GitHub prerelease contains the five checksummed assets and digest-pinned web/API images. Local builds/commits are not publication evidence.
5. Provide the separate [PhoneApps continuation prompt](../phoneapps-sync-apk-handoff.md), preserving existing changes and identifying the built installable APK by absolute path, build mode, version, SHA-256, package ID and signing certificate. Do not promise an APK exists before building it.

## Current release gates

The owner confirmed completing manual tests for this exact candidate. GitHub authentication is available. PR #15 checks on the first pushed commit exposed two fail-closed blockers: critical `cross-spawn` 7.0.6 (now lockfile-resolved to 7.1.2) and 20 Gitleaks findings that were verified source/kit SHA-256 false positives (now addressed with narrow path/rule/value exceptions and regressions). These security updates require a new hosted run before normal merge/tag/publication; do not bypass either gate. GHCR package visibility/access and repository environment protections must be verified when the release workflow reaches those gates.

Physical-device/native-rendered UI and external-ingress validation remain unperformed, and ambiguous legacy custom-food gram bases are not repaired. Full repair checks and disposable actual-client evidence already recorded in the follow-up spec are not needlessly repeated for a metadata-only version bump.

## Execution evidence

- Completed repairs are saved in local commits `86031e6` (Go/API handoff) and `32da6b8` (web workflows and specifications).
- Package, root lockfile and unreleased manifest versions are synchronized to `1.0.0-beta.179`; no dependency version changed.
- All 30 focused Compose/image/release/lint-policy contracts passed; strict backend/source kit freshness still matches both reviewed fingerprints.
- The PhoneApps continuation prompt is provided separately. Its integration document still contains stale intermediate 'current' fingerprints/counts; the prompt explicitly requires correcting them against the final recorded evidence before phone handoff.
- `npm run docker:build:local` succeeded in 161 seconds. Both images are `linux/amd64` with OCI version `1.0.0-beta.179`: web `recipetool-dietledger:1.0.0-beta.179`, image ID `sha256:26ad49dfddf27e3b33bb6026172391daf13856e84aabe14859544cc50c63b9e3`; API `recipetool-api:1.0.0-beta.179`, image ID `sha256:80ada5ebf67a8b0eda3b54c368b86730ae0db37c27a40b34fc7cc99a264f8781`. Build log: `/tmp/dietledger-beta179-build.q1nRQhHh/build.log`. These are local image IDs, not published registry digests; the hosted workflow must rebuild/scan its exact approved tag.
- Initial hosted run `46781389251`: Go and API-kit contract passed; web tests/build passed but its npm audit failed on the advisory above; source-history scan failed on the now-reviewed checksum false positives. The follow-up PR commit must pass the complete hosted checks. No containers/services were started or restarted. No tag publication, hosted release dispatch or installation deployment has been performed for this candidate.

# PhoneApps synchronization APK continuation prompt

Copy the following into a coding session for `/library/Repositories/PhoneApps`. This authorizes the separate phone-repository work when the owner submits it; no APK is claimed to exist yet.

```text
Update, build and push the completed DietLedger PhoneApps synchronization candidate, and give me the exact APK I can send to my Android phone.

Repository: /library/Repositories/PhoneApps (GitHub DietLedger/PhoneApps).
Companion backend: /library/Repositories/DietLedger, local beta candidate 1.0.0-beta.179. Check actual GitHub release status; do not assume the candidate was published or my server updated.

Read repository instructions (there is currently no root AGENTS.md; read dietledger-sync-api-agent-kit/AGENTS.md), app/README.md and both repositories' docs/specs/web-mobile-sync-followup.md. Preserve the existing uncommitted fix/web-mobile-sync work, based on mvp/1526cbd. Fetch and compare remote branches before integration; do not reset, discard, blindly pull over dirty files, force-push, or overwrite newer work. I authorize logical commits and an ordinary push of the phone fix branch; do not merge another branch remotely or change repository settings without asking.

The reviewed backend source SHA-256 is 9b45e1c73be7583f1c78d729c85e9aea034c7a11ac076c2a128da17f133ce9b3 and the exact kit archive SHA-256 is 2c074c9709a0afb431d1baba1b62526c92b687472306a3eddbec472d7d9f19fd. Verify copied provenance against those fingerprints and the companion archive. Do not silently refresh the reviewed inventory or replace it with an older commit-only kit. Correct stale 'current' fingerprints/counts in docs/specs/dietledger-mobile-live.md: final evidence is 650 web tests, 73 Flutter tests and /tmp/dietledger-cross-client-followup.23H82y/RESULTS.md. Keep historical evidence clearly historical.

Use pinned Flutter 3.35.7 (adc901062556672b4138e18a4dc62a4be8f4b3c2), Dart 3.9.2, JDK17 and the documented Android SDK/Gradle toolchain. Run the offline kit verifier and its tests, locked dependency resolution, Dart format check, analysis and full Flutter tests. Do not needlessly repeat the disposable backend runtime.

After checking remote versions, bump app/pubspec.yaml from 0.2.0+2 to 0.2.1+3 if that is still the next unused version; otherwise stop and establish the correct next version. Build the real disconnected production entrypoint lib/main.dart as a universal signed DEBUG APK for personal sideloading (flutter build apk --debug). Current release signingConfig is null: do not hand me an unsigned release APK or invent/upload a signing key. Do not embed an API key or server credentials. Keep package ID org.dietledger.dietledger_mobile.

Verify the resulting APK's version, package ID and signature with Android SDK tools. Copy the newly built app/build/app/outputs/flutter-apk/app-debug.apk to app/build/sideload/DietLedger-0.2.1+3-beta179-debug.apk (adjust the version only if required above). Keep build products and signing keys out of Git. Report the absolute APK path, filename, size, SHA-256, package/version, signing certificate SHA-256, exact source commit, push ref and whether hosted checks passed. Explicitly label this a debug-signed personal test APK, not a production release. If an existing installed app has a different signing certificate, warn that it cannot be updated in place; never uninstall it or erase its data automatically.

Do not install, operate or connect to my physical phone, connect to a live backend, touch live data, deploy DietLedger, publish an app-store/release artifact, or change signing credentials. I will transfer/install the identified APK myself. If GitHub authentication is missing, ask me to run gh auth login locally; never ask for tokens in chat or claim a push succeeded without evidence.
```

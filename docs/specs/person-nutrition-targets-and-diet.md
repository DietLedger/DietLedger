# Person nutrition targets and diet assignment

Status: backend implementation only. Web and PhoneApps UI work remains proposed; no deployment performed.

## Objective

Selecting a person in Nutrition should show that person's saved goals, targets, and diet without requiring a second selection. Keep the existing People and Diets screens, profile records, APIs, and nutrition calculations. Add only the missing association and UI wiring.

## What already exists

- `person_profiles` already stores weight goal/date, calorie override, protein/carbs/fat/fiber goals, sodium and sugar limits, and vitamin D/calcium/iron/potassium goals. It also stores the inputs and overrides used by existing energy calculations. The Go profile API already handles these fields, but the People editor only exposes some of them. Some dashboard displays already consume them.
- `dietary_profiles` already stores reusable diets, tags, allergens, and nutrient thresholds. Nutrition currently takes its diet from a separate transient selection, so changing people can leave the previous person's diet applied.

## Proposed changes

1. **Persist one optional diet per person.** Migration `000038` adds nullable `dietary_profile_id` to `person_profiles` and a same-account composite foreign key that clears only the diet ID on deletion. The same diet can be assigned to more than one person. Do not backfill from the transient selection or auto-assign the Diabetes-aware starter. No existing goals, logs, or diets are moved or copied.
2. **Extend the existing profile API.** Add `dietaryProfileId` to `/api/profiles` create/read/update shapes. On update, omitted means keep the assignment, `null` means clear it, and an ID means assign it. Validate that the person and diet belong to the same account, including for administrator requests, using the existing PostgreSQL write path. Reject invalid or foreign assignments without changing the record. For personal keys, expose the field only with `profiles:read` and `dietary:read`, including on write responses. Assigning or clearing requires `profiles:write` and `dietary:read`: this changes the person, not the diet definition. Keep existing scopes for editing diet definitions. Existing profile requests that omit the new field retain their behavior. Authorized reads always return the field (`null` when unassigned) so the phone can distinguish a supported, unassigned profile from an older server. Do not expand the key route allowlist or bump the contract version for this additive field.
3. **Put the settings on the existing People editor.** Add a **Diet** selector (`None` or an existing dietary profile) and a **Nutrition targets** section exposing the already-stored macro, fiber, sodium/sugar, and micronutrient values. Use existing unit labels and validation. Blank optional targets stay unset; editing unrelated fields must not erase saved targets. Keep the current calorie and weight/goal-date fields and the existing diet editor. Show the assigned diet on the person card.
4. **Use the assignment in Nutrition.** Resolve the selected person's saved diet through the existing React Query profile data and apply it to the existing diet badges, daily alerts, and nutrition dashboard export. Show saved goals and limits with their units even when there are no log entries. Switching people switches the goals and diet together; an unassigned person shows **No diet assigned** and never inherits a transient diet. If the assigned diet cannot load, show it as unavailable rather than silently substituting a different diet. Keep diet rules separate from personal progress targets: if both specify sodium, label them separately rather than picking a hidden winner. Keep the existing calorie precedence and calculations; distinguish calculated/default values from explicit saved targets. Do not turn daily guidance or per-serving/density rules into another kind of target.

## Scope and assumptions

- One active assigned diet per person; the existing dietary profile already supports multiple dietary tags, allergens, and thresholds. No many-to-many table, copied diet rules, or new goal records.
- The Recipes page remains independent because it has no person selector. Keep its explicit recipe-filter choices. Keep **Compliance Report** out of scope: its current nutrition-profile selector does not drive report calculations, and this change should not present it as a working person-specific assessment.
- No changes to formulas, historical food logs, meal planning, or deployment architecture. Reuse React Query for saved records and Zustand only for UI selection.

## PhoneApps integration

Reviewed the connected Flutter app in the adjacent `PhoneApps` checkout, not the old demo coverage. `app/lib/live/api.dart` already decodes the personal nutrient goals. `app/lib/features/track/dashboard.dart` already shows them in Nutrition budget / Nutrient details, but `app/lib/live/track.dart` only edits energy, protein, carbs, and fat. The connected app does not fetch diets today. Its goal editor already fetches the full profile, saves via PUT, and reloads the profile list after an edit.

- Extend that editor to include the existing weight goal/date and remaining nutrient fields. Preserve existing full-PUT fields the phone does not edit (e.g. demographic and energy-calculation inputs); blanking a visible target clears only that target. Keep the existing create flow and let users edit after creating a profile.
- Reuse the active profile in Track. Make saved targets and the weight goal/date visible without requiring diary access or food entries; keep missing diary totals distinct from zero. Decode the optional `dietaryProfileId`, fetch existing diet choices/details via `GET /api/dietary-profiles`, and show the assigned diet and its configured limits separately from personal targets. The selector uses the same scoped profile PUT and explicit `null` to clear. Reuse the existing reload after save, and tie pending diet data to the selected profile and connection so a delayed response cannot show another person's diet.
- No new phone nutrition formulas, diet editor, or local dietary assessment engine. The phone shows stored targets and diet rules; it does not infer clinical suitability or present unset calories as a personalized target. Existing keys without `dietary:read` retain profile goals and logging; hide the diet field/selector and do not send it on update. When a key has the read scopes but the server omits the association field, leave diet editing disabled and keep the existing goals workflow. Verify an assignment by read-back so an unsupported or unapplied write cannot look successful.
- Deliver the additive server contract first, then update the connected phone flow against it. Refresh the scoped API operation/field handoff and PhoneApps live spec when implementing; its copied agent kit pins a revision that predates the scoped-key API and should not be used as the current contract.

## Verification and docs

- Start with failing PostgreSQL/API tests on a disposable database: migration preserves existing rows and targets; create/read/assign/clear round trips; omitted fields preserve the assignment; foreign assignment is rejected; deleting a diet clears links but preserves people and logs. Cover scoped-key reads/writes, redaction, and the current phone's full PUT with no diet field.
- Add focused web regressions: two people with different goals and diets plus an unassigned person; switching and reloading; missing diet data; saved targets visible before logging; separate personal and dietary limits; existing calorie precedence; editing and clearing optional fields. Run the focused Go and frontend suites, type checking, and a browser walkthrough of People → Nutrition → switch person.
- Add PhoneApps coverage in `app/test/live_api_test.dart` and the live Track/widget tests: older payload vs. explicit null, profile-only vs. dietary scopes, goal updates preserving assignment, profile switching while a diet read is pending, read-back after assignment/clear, and targets with empty or unavailable diary data. Run focused Flutter tests and analysis; verify web and phone read the same saved profile against one disposable HTTPS test instance before claiming live compatibility.
- Backend docs updated: `docs/PROJECT.md`, `docs/NUTRITION_DOMAIN.md`, `docs/ARCHITECTURE.md`, and `docs/sync-api/`. The older pinned downloadable kit was not regenerated. No testing-policy or architecture change.

## Backend verification

`TestProfileDietPhoneContract` first failed because the response did not include the association field. The new profile-diet tests and existing personal-key route tests passed after implementation on disposable loopback PostgreSQL 17. Full `go test -count=1 -timeout=240s ./...` passed on the same isolated database (116.857 s); `go vet ./...` and whitespace checks passed. No Flutter/UI tests or real HTTPS deployment were run in this backend slice.

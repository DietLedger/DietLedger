# Nutrition Domain

> This document defines the nutrition domain used throughout DietLedger.
>
> Nutrition is one of the highest-risk domains in the system.
>
> Incorrect nutrition behavior directly impacts:
>
> - food logging
> - meal planning
> - recipe analysis
> - dietary compliance
> - health tracking
> - reporting
>
> Changes to this domain require additional scrutiny.

Testing requirements for nutrition logic are defined in TESTING_STRATEGY.md.

---

# Domain Mission

The purpose of the Nutrition Domain is:

> Determine what a person is eating and how that compares to their goals.

All nutrition functionality ultimately supports this objective.

---

# Domain Ownership

The Nutrition Domain owns:

- nutrient calculations
- calorie calculations
- macro calculations
- micronutrient calculations
- food intake tracking
- nutrition reporting
- health metrics
- weight tracking
- goal tracking
- dietary compliance calculations

---

# Domain Boundaries

The Nutrition Domain does not own:

## Recipe Authoring

Owned by the Recipe Domain.

Recipes provide nutrition inputs.

---

## Meal Planning

Owned by the Meal Planning Domain.

Meal plans consume nutrition information.

---

## Grocery Planning

Owned by the Grocery Domain.

Nutrition provides ingredient and nutrient data.

---

## Publishing

Owned by the Publishing Domain.

Nutrition provides analysis data only.

---

## Authentication

Owned by the Platform Domain.

Nutrition does not manage identity or access.

---

# Core Nutrition Pipeline

The canonical nutrition flow is:

```text
Food Data
    ↓
Ingredients
    ↓
Recipes
    ↓
Food Log Entries
    ↓
Daily Totals
    ↓
Goals
    ↓
Insights
```

Future implementations should preserve this model.

---

# Core Domain Entities

## Food Item

A food source with nutrient information.

Sources include:

- USDA foods
- custom foods
- imported foods

Food items are the foundation of all nutrition calculations.

---

## Ingredient

A food item attached to a recipe with an amount and unit.

Ingredients carry nutrient data.

---

## Recipe

A collection of ingredients.

Recipes derive nutrient totals from ingredient nutrients.

Recipes are nutrition inputs.

---

## Food Log Entry

A historical record of food consumption.

Food log entries are nutrient snapshots.

They are not live references.

---

## Person Profile

Represents a person being tracked.

Contains:

- demographics
- goals
- activity level
- health information

---

## Weight Entry

Historical body weight measurement.

Used for:

- BMI
- BMR
- TDEE
- trend calculations

---

## Dietary Profile

Defines dietary restrictions.

Examples:

- allergens
- dietary tags
- nutrient thresholds

Used for compliance analysis. A person profile can point to one optional, same-account dietary profile; more than one person can use the same diet. Removing a diet clears those links without changing personal goals or historical logs. A diet's thresholds and a person's saved goals are separate facts; assigning a diet does not overwrite or reinterpret personal targets.

---

# Canonical Nutrient Model

The system uses a fixed nutrient set.

## Required Nutrients

- calories
- totalFat
- saturatedFat
- transFat
- cholesterol
- sodium
- totalCarbs
- dietaryFiber
- totalSugars
- addedSugars
- protein
- vitaminD
- calcium
- iron
- potassium

All nutrition-carrying entities should use this same nutrient set.

---

# Nutrition Principles

## Nutrition Is Derived Data

Nutrition values are calculated.

Nutrition should not be manually authored except where explicitly allowed.

---

## Published Custom Recipe Nutrition

A recipe can explicitly use authoritative `customNutrition` instead of deriving totals from ingredients. These are whole-recipe totals (`basis: "recipeTotal"`), with provenance, original label and explicit `missingNutrients`. They are never distributed among ingredient rows or added to ingredient totals. Descriptive ingredient rows do not assert zero nutrition or require food matches for this recipe mode. Normal recipes retain ingredient-derived totals and ordinary import readiness checks.

Divide custom totals by current yield for per-serving values. Changing yield redistributes fixed whole-recipe facts; scaling the complete recipe scales its totals. A linked recipe ingredient consumes the existing whole-recipe multiplier of the authoritative child totals. Its snapshot also retains the child's missing-nutrient list; regular parents propagate the union of missing ingredient nutrients rather than representing those values as measured zeros. Ingredient edits do not silently replace a published analysis, and recipe updates do not rewrite historical food-log snapshots.

Missing label nutrients are unreported rather than measured zero. The canonical numeric model uses zero placeholders alongside explicit missing metadata; display a source/missing notice. Independent clients read totals from `customNutrition.nutrients` and completeness from the outer `missingNutrients`, after validating `basis: "recipeTotal"`; the wrapper itself is not a flattened nutrient snapshot. Plan-to-diary logging requires at least one known nutrient, not merely a known portion multiplier. Entirely unknown facts must not become a confirmed all-zero log. Explicit known zeros remain usable; partial recorded facts must be labeled incomplete. The existing scalar food-log API cannot preserve every unknown-versus-zero distinction after reload (tracked separately as backend issue #11). Preserve unsupported source nutrients and original %DV in the label text. Converting a printed %DV to an amount requires a cited source-era DV and disclosure that rounded percentages yield approximate amounts—not a modern-DV reinterpretation. The December 2010 family-meals extraction uses historical calcium 1,000 mg and iron 18 mg DVs, verified in [FDA's legacy nutrition-labeling database guidance](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-guide-developing-and-using-data-bases-nutrition-labeling).

See `specs/custom-recipe-nutrition.md`. This explicitly authorized workflow supersedes the earlier whole-recipe-label deferral; ingredient-level unconfirmed supplied facts still require their separate review workflow.

## Recipe Scaling

Recipe ingredient amounts scale proportionally by default, with units preserved; yield and authoritative whole-recipe custom nutrition use the same factor. The frontend preview must display the exact amount/unit that Apply Scale will save. Ingredient-name classifiers must not match seasoning words as substrings inside composite foods or negative descriptors such as “no salt added.”

An optional **Large batch scaling (Beta)** may show an adjustable starting estimate for identified dried seasonings only, and only for 2×–4× increases. The initial estimate is 75% of the proportional amount (1.5× at a 2× batch); it is a reviewable culinary heuristic, not nutrition science or a validated universal rule. Fresh herbs, salt, uncertain ingredient forms, and factors outside this range remain proportional. Each suggested row can be restored to proportional scaling. Above 4×, advise a tested quantity recipe or multiple smaller batches rather than extrapolating the heuristic. Do not silently change acids, leaveners, thickeners, temperatures, times, or published recipe nutrition under this beta.

This conservative approach reflects available institutional guidance: University of Wyoming Extension suggests starting at 1.5× seasoning when doubling and adjusting to taste, while advising multiple batches beyond fourfold; the Institute of Child Nutrition's USDA Recipe Standardization Guide says ingredient groups including herbs/spices require special attention and recommends preparing/testing the recipe rather than supplying one formula. Sources: https://uwyoextension.org/uwnutrition/newsletters/scaling-up-or-down/ and https://theicn.org/cicn/resources/131/usda-recipe-standardization-guide-for-school-nutrition-programs/109523/usda-recipe-standardization-guide-for-school-nutrition-programs.pdf.

## Deterministic Calculations

Identical inputs must produce identical outputs.

This applies to:

- nutrient totals
- calorie totals
- Daily Values
- BMI
- BMR
- TDEE
- goal calculations

---

## Traceability

Users should be able to understand:

- where values originated
- how calculations were performed
- which foods contributed

Avoid opaque calculations.

---

## Accuracy Over Complexity

Prefer understandable and verifiable calculations.

Avoid complex estimation models unless clearly justified.

---

## Food Selection Eligibility

Food selection eligibility depends on meaningful canonical nutrition data, not calories alone. Positive-calorie foods remain eligible. Zero-calorie foods are eligible for seeding, live-search caching, database searches, and food-record selectors when at least one other canonical nutrient is positive (for example, table salt's sodium); records with no positive canonical nutrient values remain excluded. Do not fabricate calories from generic macro factors: a zero-calorie food keeps its source calorie value of zero while its other nutrients are retained. In recipe Change match and recipe import, a separate explicit **Use no nutrition** action remains available for ingredients with no useful nutrition data; it creates a manual zero-nutrient snapshot, distinct from selecting a zero-calorie food record.

## Snapshot Semantics

Food log entries are historical records.

When a recipe changes:

Existing food log entries do not automatically change.

This behavior is intentional. Persisted nutrients already describe the consumed amount: a 450 kcal, 1.5-serving entry is still 450 kcal when renamed, not 675 kcal. Metadata-only full snapshot writes retain source identity, portion context and original precision. Ordinary quantity corrections scale once by the new/old portion ratio. The existing authoritative custom-recipe rule is distinct: deliberately changing a custom recipe's source or portion uses current server-owned totals; clients must label and preview that basis, not promise historical-ratio scaling and then display a different persisted value.

Reusable custom-food facts are per 100 g. Manual diary nutrition with no known gram weight must not be automatically copied into that catalog as if its serving were 100 g. Explicit reusable-food saves require a real gram basis and normalize exactly once. Ambiguous historical custom-food rows cannot be repaired by guessing their original weight and are not automatically rewritten.

---

# Canonical Business Rules

## Nutrient Snapshots

Ingredients and food log entries store nutrient snapshots.

They do not maintain live references to source foods.

---

## Historical Data Is Immutable

Food log entries represent historical consumption.

Recipe edits should not silently alter historical records.

---

## Consistent Nutrient Definitions

A nutrient must have the same meaning everywhere in the application.

---

## Reproducible Results

The same profile and food log data should always produce the same nutrition outcomes.

---

# Health Calculations

## BMI

BMI calculations are canonical business logic.

Changes require review.

---

## BMR

Supported BMR equations are canonical business logic.

Changes require review.

---

## TDEE

Activity multipliers are canonical business logic.

Changes require review.

---

## Goal Calories

Goal-calorie calculations are canonical business logic.

Changes require review.

---

# FDA Daily Values

FDA Daily Values are considered authoritative.

Changes require explicit review.

Daily Value calculations should remain consistent throughout the application.

---

# Dietary Compliance

Dietary compliance determines whether foods or recipes satisfy a dietary profile.

Compliance may consider:

- allergens
- dietary tags
- nutrient thresholds

Compliance logic is considered high-risk functionality.

## Diabetes-aware Starter Targets

The optional, editable Diabetes-aware profile is available by default without enabling recipe filtering. The ADA 2026 guidance supports individualized meal plans, at least 14 g fiber/1,000 kcal, and sodium below 2,300 mg/day when clinically appropriate ([primary source, section 5](https://pmc.ncbi.nlm.nih.gov/articles/PMC12690188/)). There is no universal carbohydrate percentage, grams-per-meal limit, or total-sugar allowance for everyone with diabetes. Favor whole/minimally processed foods, nonstarchy vegetables, whole fruit, legumes, whole grains, lean proteins and unsaturated fats; minimize sugary drinks, added sugar and saturated-fat-rich foods. Individual carbohydrate changes may require care-team supervision.

The Recipes filter button is labeled **Diabetic**; it is an opt-in, customizable starting point. Users are responsible for choosing and adjusting their own filter settings, preferably with their care team. The application applies the fiber density as an explicitly limited recipe-discovery screen, not an ADA recipe-certification rule. A lean protein or another suitable meal component can fail this screen. The editable sodium daily maximum is separate daily guidance and never divided into an invented per-recipe allowance. Optional recipe limits use one current recipe serving (`perMealMax` wire field); carbohydrate limits count total carbohydrate, not automatically subtracted fiber/net carbohydrate. `per1000KcalMin` means a nutrient minimum per 1,000 kcal, never a maximum or a daily alert.

The Go API evaluates authoritative stored recipe nutrition, without ingredient double-counting for custom recipes, and respects missing facts/linked-child missing metadata. Missing required nutrients, invalid yield/calories/facts or no recipe criteria yield notAssessed rather than a pass. All enabled recipe criteria must be known and met for a match. The browser filters confirmed results and never infers diabetes suitability from ingredient names. Results do not predict glucose response, certify dietary safety, prescribe insulin, or replace an individualized eating plan. Historical food logs and other dietary rules are unchanged. See `specs/diabetes-aware-dietary-filter.md`.

---

# Serving Calculations

Serving calculations determine:

- recipe nutrient totals
- per-serving nutrients
- food log nutrient values

Serving calculations are considered high-risk functionality.

---

# Unit Conversion

Nutrition calculations depend on unit normalization.

Examples:

- grams
- kilograms
- milligrams
- ounces
- pounds
- cups
- tablespoons
- teaspoons

Unit conversion behavior must remain consistent across the application.

Printable cookbook PDF units are presentation-only: they do not change stored ingredient amounts or nutrient snapshots. Weight-to-weight conversion uses exact unit factors, and small nonzero printable weights must not round to zero. A volume or count may be printed in grams only when an unambiguous USDA portion for that specific matched food supplies a positive gram weight for the same measure. Nutrition's existing water-density and whole-item heuristics are **not** reliable printable ingredient weights. Where food-specific weight data is absent or ambiguous, Grams PDF mode leaves the ingredient's original amount and unit visible with a notice; older imported foods need their USDA portion metadata re-seeded to become convertible.

---

# Goal Tracking

Nutrition goals may include:

## Calories

Daily calorie targets.

---

## Macronutrients

- protein
- carbohydrates
- fat

---

## Micronutrients

- fiber
- sodium
- sugar
- vitamin D
- calcium
- iron
- potassium

Goals are used for:

- progress tracking
- dashboard reporting
- nutrition insights

Profile PUT is a full write for existing personal fields. Clients must preserve fields not edited by their form; omitting an optional nutrient target clears it rather than leaving it unchanged. Only `dietaryProfileId` has special omission-preserves/null-clears semantics. A web edit must not erase targets entered by a phone client, and explicit blank target inputs clear only those targets. Saved targets remain visible without food-log entries and are separate from calculated/default calorie guidance.

Nutrition views resolve the selected person's persisted diet, not an unrelated transient diet selection. Changing people switches goals and diet together. No assignment means no diet; a failed or pending assigned-diet read cannot substitute another person's diet or stale dietary guidance. Personal targets and diet thresholds are labeled separately rather than merged into a hidden precedence rule. Recipe discovery retains its independent filter selection. Current editors additionally submit the profile revision captured with the draft and retain inputs on a conflict instead of overwriting another client's changes. Foreground phone refresh rereads targets, assignment, diet and diary; this is not a promise of realtime synchronization. See `specs/web-mobile-contract-sync.md` and `specs/web-mobile-sync-followup.md`.

---

# High-Risk Areas

Changes in the following areas require additional review.

## Nutrient Mapping

Food source → nutrient conversion.

---

## Serving Calculations

Recipe and food serving logic.

---

## Daily Value Calculations

FDA reference calculations.

---

## Food Log Aggregation

Daily, weekly, monthly, and yearly summaries.

---

## Weight Calculations

BMI, BMR, TDEE, and projections.

---

## Dietary Compliance

Allergen detection and compliance logic.

---

## Goal Calculations

Calorie and nutrient target calculations.

---

# Known Domain Concerns

These are known issues and tradeoffs.

They should remain visible to contributors.

- ~~inconsistent unit conversion constants~~ — resolved: canonical tables live
  in `src/lib/unit-conversion.ts` (TypeScript) and `sync-server/units.go`
  (Go); both must mirror each other (weight factors exact, volume factors
  water-density approximation, `whole` = 100g heuristic, unknown units
  contribute 0 grams). Fixture suites on both sides pin the values.
- ~~vitamin D naming inconsistency~~ — resolved: `vitaminD` is micrograms
  everywhere (labels use the 20 mcg Daily Value; goals are micrograms). USDA
  ingestion converts IU at 40 IU per microgram (`resolveVitaminD` in
  `sync-server/seed.go`); migration `000023` corrected previously stored IU
  values in `food_items` and USDA-linked `ingredients`. Pre-migration food
  log / day-plan snapshots intentionally keep legacy values (historical
  immutability).
- ~~limited server-side nutrition validation~~ — resolved: the Go API
  validates nutrient numbers (non-negative, bounded), servings (recipes
  >= 1; logs > 0), body measurements (height <= 300cm, weight <= 1000kg),
  and enum whitelists (meal slots, source types, sex, activity level) on
  create and update paths. See `sync-server/validation_nutrition.go`.
- USDA Foundation energy ingestion: use kcal nutrient 2048/958 (Atwater specific) when available, then 2047/957 (general), then legacy 1008/208; do not sum variants or derive calories from macros when USDA provides no energy. The shared Go converter accepts both nested bulk-dataset `nutrient`/`amount` and flat live-search `nutrientNumber`/`value` records. Food eligibility is based on meaningful canonical nutrition, not calories alone: zero-calorie records with another positive nutrient (e.g. table salt's sodium) remain selectable, while records with no positive canonical nutrients are excluded. USDA can report negative analytical differences (e.g., FDC 2727569 has −0.42825 g carbohydrate by difference per 100 g); canonical ingested nutrient quantities are floored at zero, not rederived. Ingredient creation likewise floors negative values from previously stored food rows. The Go API still rejects direct negative ingredient nutrients. Reimporting USDA data updates food items by FDC ID, but does not silently rewrite ingredient or historical food-log nutrient snapshots.
- snapshot staleness tradeoffs
- glycemic index coverage gaps
- source type inconsistencies
- calorie calculation interpretation differences
- vitamin D display unit spellings still vary cosmetically (`ug` vs `mcg`);
  both mean micrograms

These are known design concerns, not necessarily defects.

---

# Ingredient Nutrition Intent and Imported Facts

- Canonical nutrient zeros do not prove user intent. Only the durable `zeroNutritionOverride` choice counts as deliberate no-nutrition; compatible legacy migration is limited to provable manual `fdcId=-3` unlinked all-zero rows.
- A package nutrient snapshot is not a trusted food link. Ingredient-level supplied facts retain their basis (`per100g`, `perServing`, `ingredientAmount`, or `unknown`), units and provenance as unconfirmed data until reviewed and linked through a server-owned resolution workflow.
- Missing USDA/custom-food/recipe identities remain unresolved source facts without dangling live references. Historical food-log snapshots are unchanged.
- Ingredient ordering is recipe content and is persisted independently of regenerated local row UUIDs.
- Import source verification and owner recipe/book backup preserve unchanged ingredient snapshots, deliberate zero intent and unconfirmed source facts without recalculating them. Repairing a staged ingredient recalculates that match from its verified canonical source and current amount/unit using existing conversion semantics; affected staged linked parents use final stored child totals. Unrelated snapshots and historical logs remain unchanged. USDA food-specific portion weights survive native/staged backup transfer so a later rematch uses the same grams. Referenced authorized custom-food copies with the same portable identity must have equal canonical name/nutrients; conflicting copies make export fail instead of choosing whichever was read first. Backup does not publish supplied nutrition or rewrite historical food logs. Native bundles are not a trusted source for absent FDC records: imported FoodItems never insert or overwrite the shared standard-food catalog. Existing trusted records verify links; absent records leave ordinary imports quarantined with original quantities, ingredient snapshots, explicit missing-nutrient metadata and unconfirmed source facts/portions in owner batch context. Offline owner-backup restore preserves that context, including sources formerly available on the exporting instance, rather than treating unknown nutrition as zero or publishing package food facts. Whole-recipe custom nutrition retains its separate explicit authority, without certifying descriptive ingredient foods. Existing uncertain legacy standard rows are not automatically cleansed or reclassified. See `specs/security-sharing-trust-verification.md`.

# Validation Expectations

Nutrition calculations should:

- be deterministic
- be testable
- be reproducible
- avoid hidden state
- avoid silent recalculation of historical data

Changes must follow TESTING_STRATEGY.md.

---

# Nutrition Success Criteria

The Nutrition Domain succeeds when users can:

- accurately log food intake
- understand nutrient consumption
- compare intake against goals
- monitor long-term trends
- identify dietary issues
- make informed nutrition decisions

Every nutrition feature should improve one or more of these outcomes.

---

# Nutrition Change Checklist

Before modifying nutrition logic:

## Calculation Impact

- Does this change nutrient calculations?
- Does this change serving calculations?
- Does this change FDA Daily Values?

## Historical Impact

- Does this change historical results?
- Does this change snapshot behavior?

## Health Impact

- Does this change BMI?
- Does this change BMR?
- Does this change TDEE?
- Does this change goal calculations?

## Compliance Impact

- Does this affect allergen detection?
- Does this affect dietary compliance?

## Reporting Impact

- Does this affect dashboards?
- Does this affect reports?
- Does this affect trends?

## User Impact

- Will users see different numbers?
- Will existing behavior change?

If any answer is yes, treat the change as high risk and document the impact.
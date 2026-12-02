import type { IngredientRecord, RecipeRecord, IngredientGroup } from '@/lib/api-client';
import { unitToGrams } from '@/lib/unit-conversion';

export interface InstructionStep {
  id: string;
  text: string;
  groupId: string | null;
}

export interface InstructionGroup {
  id: string;
  title: string;
}

export interface InstructionsPayload {
  steps: InstructionStep[];
  groups: InstructionGroup[];
}

export type InstructionSlot =
  | { type: 'item'; step: InstructionStep }
  | { type: 'group'; group: InstructionGroup; items: InstructionStep[] };

/** Group only consecutive steps; the serialized array is the cooking order. */
export function instructionSlots(steps: InstructionStep[], groups: InstructionGroup[]): InstructionSlot[] {
  const slots: InstructionSlot[] = [];
  for (const step of steps) {
    const group = groups.find(g => g.id === step.groupId);
    const previous = slots[slots.length - 1];
    if (!group) slots.push({ type: 'item', step });
    else if (previous?.type === 'group' && previous.group.id === group.id) previous.items.push(step);
    else slots.push({ type: 'group', group, items: [step] });
  }
  return slots;
}

export interface Ingredient {
  missingNutrients?: string[];
  id: string;
  fdcId: number;
  name: string;
  amount: number;
  unit: string;
  description: string;
  calories: number;
  totalFat: number;
  saturatedFat: number;
  transFat: number;
  cholesterol: number;
  sodium: number;
  totalCarbs: number;
  dietaryFiber: number;
  totalSugars: number;
  addedSugars: number;
  protein: number;
  vitaminD: number;
  calcium: number;
  iron: number;
  potassium: number;
  groupId: string | null;
  linkedRecipeId: string | null;
  sourceType?: 'usda' | 'custom_food' | 'recipe' | 'manual';
  sourceKey?: string | null;
  prepInstructions: string[];
  storageLocation: string;
  position?: number;
  zeroNutritionOverride?: boolean;
  unresolvedSource?: import('@/lib/types').IngredientSourceReference | null;
  unconfirmedNutrition?: import('@/lib/types').UnconfirmedIngredientNutrition | null;
}

export interface Recipe {
  description?: string;
  customNutrition?: import('./types').CustomRecipeNutrition | null;
  id: string;
  readonly portableId?: string;
  name: string;
  servings: number;
  servingName: string;
  prepTime?: string;
  cookTime?: string;
  instructionSteps: InstructionStep[];
  instructionGroups: InstructionGroup[];
  ingredientGroups: IngredientGroup[];
  createdAt: string;
  updatedAt: string;
  ingredients: Ingredient[];
  leftoverStorage?: string;
}

export interface FDAFood {
  fdcId: number;
  customFoodId?: string;
  description: string;
  brandOwner: string | null;
  dataType: string;
  servingSize: number;
  servingSizeUnit: string;
  portions?: import('@/lib/types').FoodPortion[];
  nutrients: {
    calories: number;
    totalFat: number;
    saturatedFat: number;
    transFat: number;
    cholesterol: number;
    sodium: number;
    totalCarbs: number;
    dietaryFiber: number;
    totalSugars: number;
    addedSugars: number;
    protein: number;
    vitaminD: number;
    calcium: number;
    iron: number;
    potassium: number;
  };
}

export type NutrientKeys =
  | 'calories' | 'totalFat' | 'saturatedFat' | 'transFat'
  | 'cholesterol' | 'sodium' | 'totalCarbs' | 'dietaryFiber'
  | 'totalSugars' | 'addedSugars' | 'protein' | 'vitaminD'
  | 'calcium' | 'iron' | 'potassium';

export const NUTRIENT_KEYS: NutrientKeys[] = [
  'calories', 'totalFat', 'saturatedFat', 'transFat',
  'cholesterol', 'sodium', 'totalCarbs', 'dietaryFiber',
  'totalSugars', 'addedSugars', 'protein', 'vitaminD',
  'calcium', 'iron', 'potassium',
];

export function parseInstructions(raw: string | null): InstructionsPayload {
  if (!raw) return { steps: [], groups: [] };
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        steps: parsed.map((s: { id?: string; text?: string; groupId?: string | null }, i: number) => ({
          ...s,
          id: s.id || `migrated-${i}`,
          text: s.text || '',
          groupId: s.groupId || null,
        })),
        groups: [],
      };
    }
    if (parsed && parsed.steps) {
      return {
        steps: (parsed.steps as { id: string; text: string; groupId?: string | null }[]).map(s => ({
          ...s,
          text: s.text ?? '',
          groupId: s.groupId || null,
        })),
        groups: parsed.groups || [],
      };
    }
  } catch {}
  return { steps: [{ id: 'migrated-0', text: raw, groupId: null }], groups: [] };
}

export function serializeInstructions(payload: InstructionsPayload): string {
  if (payload.steps.length === 0) return '';
  return JSON.stringify(payload);
}

export function toPublicIngredient(ingredient: IngredientRecord): Ingredient {
  return {
    ...ingredient,
    groupId: ingredient.groupId || null,
    linkedRecipeId: ingredient.linkedRecipeId || null,
    sourceType: ingredient.sourceType ?? 'manual',
    sourceKey: ingredient.sourceKey ?? null,
    prepInstructions: ingredient.prepInstructions || [],
    storageLocation: ingredient.storageLocation ?? '',
    position: ingredient.position ?? 0,
    zeroNutritionOverride: ingredient.zeroNutritionOverride ?? false,
    unresolvedSource: ingredient.unresolvedSource ?? null,
    unconfirmedNutrition: ingredient.unconfirmedNutrition ?? null,
  };
}

export function toPublicRecipe(r: RecipeRecord): Recipe {
  const instr = parseInstructions(r.instructions);
  let ingredientGroups = r.ingredientGroups || [];
  if (typeof ingredientGroups === 'string') {
    try { ingredientGroups = JSON.parse(ingredientGroups); } catch { ingredientGroups = []; }
  }
  return {
    ...r,
    instructionSteps: instr.steps,
    instructionGroups: instr.groups,
    ingredientGroups,
    ingredients: (r.ingredients || []).map(toPublicIngredient),
  };
}

// convertToGrams delegates to the canonical tables in unit-conversion.ts
// (exact weight factors; water-density approximation for volume) so nutrition
// scaling and display/aggregation share one source of constants. The single
// special case is the documented "whole = ~100g" heuristic. Unknown units
// return 0 grams — treating an unknown amount as grams silently corrupts
// nutrition scaling.
const WHOLE_UNIT_GRAMS = 100;

export function convertToGrams(amount: number, unit: string): number {
  const norm = unit.toLowerCase().trim();
  if (norm === 'whole') return amount * WHOLE_UNIT_GRAMS;
  return unitToGrams(amount, norm);
}

export function emptyNutrition(): Record<NutrientKeys, number> {
  return {
    calories: 0, totalFat: 0, saturatedFat: 0, transFat: 0,
    cholesterol: 0, sodium: 0, totalCarbs: 0, dietaryFiber: 0,
    totalSugars: 0, addedSugars: 0, protein: 0, vitaminD: 0,
    calcium: 0, iron: 0, potassium: 0,
  };
}

export function recipeMissingNutrients(recipe: { customNutrition?: import('./types').CustomRecipeNutrition | null; ingredients?: Array<Pick<Ingredient, 'name' | 'missingNutrients'>> }): string[] {
  if (recipe.customNutrition) return [...(recipe.customNutrition.missingNutrients ?? [])];
  return [...new Set((recipe.ingredients ?? []).flatMap(ingredient => ingredient.missingNutrients ?? []))];
}

// Presentation of server-owned snapshots: custom facts replace ingredient totals.
// multiplier is a fraction of the whole recipe, NOT a serving count.
export function recipeNutrition(recipe: { customNutrition?: import('./types').CustomRecipeNutrition | null; ingredients?: Array<Partial<Record<NutrientKeys, number>>> }, multiplier = 1): Record<NutrientKeys, number> {
  const totals = recipe.customNutrition ? { ...recipe.customNutrition.nutrients } : sumNutrition(recipe.ingredients ?? []);
  for (const key of NUTRIENT_KEYS) totals[key] *= multiplier;
  return totals;
}

export function sumNutrition(items: Array<Partial<Record<NutrientKeys, number>>>): Record<NutrientKeys, number> {
  const totals = emptyNutrition();
  for (const ing of items) {
    for (const key of NUTRIENT_KEYS) {
      totals[key] += ing[key] ?? 0;
    }
  }
  return totals;
}

import type { NutritionProfileRecord } from '@/lib/types';

export const PERSON_TARGETS = [
  ['proteinGoalG', 'Protein goal', 'g'],
  ['carbsGoalG', 'Carbohydrate goal', 'g'],
  ['fatGoalG', 'Fat goal', 'g'],
  ['fiberGoalG', 'Fiber goal', 'g'],
  ['sodiumMaxMg', 'Sodium maximum', 'mg'],
  ['sugarMaxG', 'Sugar maximum', 'g'],
  ['vitaminDGoalUg', 'Vitamin D goal', 'µg'],
  ['calciumGoalMg', 'Calcium goal', 'mg'],
  ['ironGoalMg', 'Iron goal', 'mg'],
  ['potassiumGoalMg', 'Potassium goal', 'mg'],
] as const satisfies ReadonlyArray<readonly [keyof NutritionProfileRecord, string, string]>;

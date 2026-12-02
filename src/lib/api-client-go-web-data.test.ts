import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoApiClient } from './api-client-go';
import type { FoodLogEntryRecord } from './types';

// Shapes and dispatch mirror server.go profileRoutes/mealPlanRoutes and
// handlers_crud.go foodLogEntryRouter/weightEntryRouter/recipeCategoriesRouter.
const snapshot = {
  date: '2026-11-02', time: '12:30', mealSlot: 'noon', sourceType: 'recipe',
  sourceId: 'recipe', name: 'Recorded meal', servings: 1.5,
  servingAmount: 80, servingUnit: 'g', calories: 450, totalFat: 9,
  saturatedFat: 1, transFat: 0, cholesterol: 10, sodium: 300, totalCarbs: 60,
  dietaryFiber: 5, totalSugars: 8, addedSugars: 2, protein: 25, vitaminD: 1,
  calcium: 80, iron: 2, potassium: 400, lastSyncedAt: null,
} satisfies Omit<FoodLogEntryRecord, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>;

describe('source-shaped web data adapter contracts', () => {
  const api = new GoApiClient('');
  beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, options) => ({
    ok: true, json: async () => ({ ok: true, data: options?.body ? { id: 'entry', ...JSON.parse(options.body) } : [] }),
  }))));
  afterEach(() => vi.unstubAllGlobals());

  it('preserves HTTP 409 and the stable conflict code without depending on the message text', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Localized conflict message', code: 'profile_conflict' }), { status: 409 }));
    await expect(api.updateNutritionProfile('person', { name: 'Draft', expectedRevision: 'old' })).rejects.toMatchObject({
      message: 'Localized conflict message', status: 409, code: 'profile_conflict',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('keeps ordinary HTTP failure messages and status when no stable code is supplied', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Read unavailable' }), { status: 503 }));
    await expect(api.getNutritionProfiles()).rejects.toMatchObject({ message: 'Read unavailable', status: 503 });
  });
  it('PUTs the full consumed snapshot to the profile-nested diary item and unwraps the response', async () => {
    const result = await api.updateFoodLogEntry('person', 'entry', snapshot);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/profiles/person/log/entry', expect.objectContaining({ method: 'PUT', body: JSON.stringify(snapshot) }));
    expect(result).toEqual({ id: 'entry', ...snapshot });
  });
  it('DELETEs a diary item under its known profile', async () => {
    await api.deleteFoodLogEntry('person', 'entry');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/profiles/person/log/entry', expect.objectContaining({ method: 'DELETE', body: undefined }));
  });
  it('PUTs and DELETEs dormant measurement items under their known profile', async () => {
    const measurement = { date: '2026-11-02', weightKg: 70, notes: null };
    await api.updateWeightEntry('person', 'measurement', measurement);
    await api.deleteWeightEntry('person', 'measurement');
    expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ['/api/profiles/person/weight/measurement', 'PUT'], ['/api/profiles/person/weight/measurement', 'DELETE'],
    ]);
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toEqual(measurement);
  });
  it('deletes a group using its actual plan and the Go query parameter', async () => {
    await api.deleteMealGroup('plan', 'group & second');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/meal-plans/plan/groups?id=group%20%26%20second', expect.objectContaining({ method: 'DELETE' }));
  });
  it('detaches a category using the Go collection query shape, not a category subpath', async () => {
    await api.removeCategoryFromRecipe('recipe', 'category & other');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/recipes/recipe/categories?categoryId=category%20%26%20other', expect.objectContaining({ method: 'DELETE', body: undefined }));
  });
});

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAddFoodLogEntry, useUpdateFoodLogEntry, useDeleteFoodLogEntry, useDeleteWeightEntry } from './use-nutrition';
import { useUnassignCategory } from './use-categories';
import { useDeleteMealGroupAndUngroup } from './use-meal-plans';
import { queryKeys } from '@/lib/query-keys';
import { emptyNutrition } from '@/lib/recipe-types';

const api = vi.hoisted(() => ({
  createFoodLogEntry: vi.fn(), updateFoodLogEntry: vi.fn(), deleteFoodLogEntry: vi.fn(),
  deleteWeightEntry: vi.fn(), removeCategoryFromRecipe: vi.fn(),
  getDayEntriesByMealPlanId: vi.fn(), updateDayPlanEntry: vi.fn(), deleteMealGroup: vi.fn(),
}));
vi.mock('@/lib/api-client', () => ({ getApiClient: () => api }));

function setup() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}
beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);

describe('atomic server meal-group deletion', () => {
  it('issues only one DELETE with the real plan, without reading or ungrouping entries first', async () => {
    const { wrapper, client } = setup();
    const key = queryKeys.mealPlans.byWeek('2026-11-02'); client.setQueryData(key, {});
    api.getDayEntriesByMealPlanId.mockResolvedValue([{ id: 'entry', groupId: 'group' }]);
    const view = renderHook(useDeleteMealGroupAndUngroup, { wrapper });
    await act(async () => { await view.result.current.mutateAsync({ planId: 'plan', groupId: 'group', weekStart: '2026-11-02' }); });
    expect(api.deleteMealGroup).toHaveBeenCalledExactlyOnceWith('plan', 'group');
    expect(api.getDayEntriesByMealPlanId).not.toHaveBeenCalled();
    expect(api.updateDayPlanEntry).not.toHaveBeenCalled();
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
  it('does not partially ungroup entries if the server rejects deletion', async () => {
    const { wrapper, client } = setup();
    const key = queryKeys.mealPlans.byWeek('2026-11-02'); client.setQueryData(key, {});
    api.getDayEntriesByMealPlanId.mockResolvedValue([{ id: 'entry', groupId: 'group' }]);
    api.deleteMealGroup.mockRejectedValue(new Error('Not authorized'));
    const view = renderHook(useDeleteMealGroupAndUngroup, { wrapper });
    await act(async () => {
      await expect(view.result.current.mutateAsync({ planId: 'plan', groupId: 'group', weekStart: '2026-11-02' })).rejects.toThrow('Not authorized');
    });
    expect(api.updateDayPlanEntry).not.toHaveBeenCalled();
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  });
});

describe('diary mutation scope and all affected cached ranges', () => {
  it.each(['add', 'edit', 'delete'] as const)('%s invalidates every diary date/range for the person, including destination, but not another person', async operation => {
    const { client, wrapper } = setup();
    const keys = [
      queryKeys.nutrition.foodLog.byDate('person', '2026-11-02'),
      queryKeys.nutrition.foodLog.byDate('person', '2026-11-03'),
      queryKeys.nutrition.foodLog.byRange('person', '2026-11-01', '2026-11-30'),
      queryKeys.nutrition.foodLog.byRange('person', '2026-10-25', '2026-11-05'),
    ];
    keys.forEach(key => client.setQueryData(key, []));
    const foreign = queryKeys.nutrition.foodLog.byRange('other', '2026-11-01', '2026-11-30');
    client.setQueryData(foreign, []);
    const view = renderHook(() => ({ add: useAddFoodLogEntry(), edit: useUpdateFoodLogEntry(), delete: useDeleteFoodLogEntry() }), { wrapper });
    const data = { ...emptyNutrition(), profileId: 'person', date: '2026-11-03', mealSlot: 'noon' as const, name: 'Snapshot', sourceType: 'manual' as const, sourceId: null, lastSyncedAt: null, servings: 1.5, calories: 450 };
    await act(async () => {
      if (operation === 'add') await view.result.current.add.mutateAsync(data);
      else if (operation === 'edit') await view.result.current.edit.mutateAsync({ id: 'entry', profileId: 'person', date: '2026-11-02', data });
      else await view.result.current.delete.mutateAsync({ id: 'entry', profileId: 'person', date: '2026-11-02' });
    });
    if (operation === 'edit') expect(api.updateFoodLogEntry).toHaveBeenCalledWith('person', 'entry', data);
    if (operation === 'delete') expect(api.deleteFoodLogEntry).toHaveBeenCalledWith('person', 'entry');
    keys.forEach(key => expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true));
    expect(client.getQueryState(foreign)?.isInvalidated).toBe(false);
  });
  it('passes the known profile when deleting a measurement', async () => {
    const { wrapper } = setup();
    const view = renderHook(useDeleteWeightEntry, { wrapper });
    await act(async () => { await view.result.current.mutateAsync({ profileId: 'person', id: 'measurement' }); });
    expect(api.deleteWeightEntry).toHaveBeenCalledWith('person', 'measurement');
  });
  it('passes both identities on category detach and refreshes its recipe categories', async () => {
    const { wrapper, client } = setup();
    const key = queryKeys.categories.recipeCategories('recipe'); client.setQueryData(key, []);
    const view = renderHook(useUnassignCategory, { wrapper });
    await act(async () => { await view.result.current.mutateAsync({ recipeId: 'recipe', categoryId: 'category' }); });
    expect(api.removeCategoryFromRecipe).toHaveBeenCalledWith('recipe', 'category');
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

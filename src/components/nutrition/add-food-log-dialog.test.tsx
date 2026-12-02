import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AddFoodLogDialog } from './add-food-log-dialog';
import { emptyNutrition } from '@/lib/recipe-types';
import type { FoodLogEntryRecord } from '@/lib/types';
const mocks = vi.hoisted(() => ({ save: vi.fn(), update: vi.fn(), createCustomFood: vi.fn(), getRecipe: vi.fn() }));
vi.mock('@/components/ui/scroll-area', () => ({ ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/hooks/use-nutrition', () => ({ useAddFoodLogEntry: () => ({ mutateAsync: mocks.save }), useUpdateFoodLogEntry: () => ({ mutateAsync: mocks.update }) }));
vi.mock('@/lib/api-client', () => ({ getApiClient: () => ({ createCustomFood: mocks.createCustomFood, getRecipes: async () => ({ data: [{ id: 'chicken', name: 'Official chicken', servings: 4 }] }), getCustomFoods: async () => [], getRecipe: mocks.getRecipe }) }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockResolvedValue({}); mocks.update.mockResolvedValue({}); mocks.createCustomFood.mockResolvedValue({ id: 'new-food' });
  mocks.getRecipe.mockImplementation(async (id: string) => id === 'old-recipe'
    ? { id, name: 'Ordinary recipe now edited', servings: 4, ingredients: [{ calories: 9999 }], customNutrition: null }
    : { id: 'chicken', name: 'Official chicken', servings: 4, ingredients: [{ calories: 100 }], customNutrition: { basis: 'recipeTotal', nutrients: { ...emptyNutrition(), calories: 992 }, source: 'NHLBI', sourceLabel: '248 calories per serving', missingNutrients: ['vitaminD'] } });
});
afterEach(cleanup);
const recorded: FoodLogEntryRecord = {
  ...emptyNutrition(), id: 'phone-entry', profileId: 'person', name: 'Historical meal',
  sourceType: 'recipe', sourceId: 'old-recipe', date: '2026-11-02', time: '12:30',
  mealSlot: 'noon', servings: 1.5, servingAmount: 80, servingUnit: 'g',
  calories: 450, protein: 30, sodium: 200, lastSyncedAt: null, createdAt: '', updatedAt: '',
};

describe('recorded diary snapshot editing', () => {
  it('preserves every source/portion field and consumed nutrient total on a name-only edit', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={recorded} />);
    const name = screen.getByDisplayValue('Historical meal');
    await user.clear(name); await user.type(name, 'Renamed meal');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      id: recorded.id, profileId: 'person', date: recorded.date,
      data: expect.objectContaining({ ...emptyNutrition(), name: 'Renamed meal', sourceType: 'recipe', sourceId: 'old-recipe', servingAmount: 80, servingUnit: 'g', servings: 1.5, calories: 450, protein: 30, sodium: 200 }),
    })));
    expect(mocks.createCustomFood).not.toHaveBeenCalled();
  });
  it('shows recorded quantity as the nutrition input basis, not per-serving current recipe facts', () => {
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={recorded} />);
    expect(screen.getByText(/Nutrition for recorded 1.5 servings/)).toBeInTheDocument();
    expect(screen.getByText('Total: 450 kcal')).toBeInTheDocument();
  });
  it('scales recorded facts once when servings change from 1.5 to 2, keeping portion metadata', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={recorded} />);
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ servings: 2, calories: 600, protein: 40, servingAmount: 80, servingUnit: 'g' }) })));
  });
  it('does not round unchanged high-precision historical facts', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={{ ...recorded, calories: 450.123456 }} />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ calories: 450.123456 }) })));
  });
});

// The old recipe was 1200 kcal / 4 servings: 1.5 consumed servings = 450.
// Its authoritative current label is now 2400 kcal, with the same four-serving yield.
const customRecorded = { ...recorded, sourceId: 'old-custom-recipe' };
const currentCustomRecipe = {
  id: 'old-custom-recipe', name: 'Current renamed recipe', servings: 4,
  ingredients: [{ calories: 9999 }],
  customNutrition: { basis: 'recipeTotal', nutrients: { ...emptyNutrition(), calories: 2400, protein: 120 }, source: 'label', missingNutrients: [] },
};

describe('authoritative custom-recipe edit basis', () => {
  it('reads the exact linked recipe even outside the first list page but keeps metadata-only history at 450', async () => {
    mocks.getRecipe.mockResolvedValue(currentCustomRecipe);
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={customRecorded} />);
    await waitFor(() => expect(mocks.getRecipe).toHaveBeenCalledWith('old-custom-recipe'));
    expect(screen.getByText('Total: 450 kcal')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ calories: 450, servings: 1.5, name: 'Historical meal', sourceId: 'old-custom-recipe', sourceType: 'recipe', servingAmount: 80, servingUnit: 'g' }) })));
  });
  it('discloses, previews and submits current custom totals/current yield for an explicit quantity edit', async () => {
    mocks.getRecipe.mockResolvedValue(currentCustomRecipe);
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={customRecorded} />);
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    expect(await screen.findByText(/Quantity change uses current authoritative recipe nutrition/)).toBeInTheDocument();
    expect(screen.getByText('Total: 1200 kcal')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ calories: 1200, protein: 60, servings: 2, sourceId: 'old-custom-recipe', sourceType: 'recipe', servingAmount: 80, servingUnit: 'g' }) })));
  });
  it.each(['not found', 'read failure', 'mismatched identity'])('blocks guessed quantity edits when the exact source is unavailable: %s; metadata can still save', async failure => {
    if (failure === 'read failure') mocks.getRecipe.mockRejectedValue(new Error('Unavailable'));
    else mocks.getRecipe.mockResolvedValue(failure === 'not found' ? null : { ...currentCustomRecipe, id: 'wrong-recipe' });
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={customRecorded} />);
    expect(await screen.findByText(/Recipe source unavailable; metadata-only edits can retain the recorded facts/i)).toBeInTheDocument();
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    expect(await screen.findByText(/Recipe source unavailable.*restore the recorded servings to save metadata/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('Total: — kcal')).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    await user.clear(servings); await user.type(servings, '1.5');
    expect(screen.getByText('Total: 450 kcal')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ calories: 450, servings: 1.5, sourceId: 'old-custom-recipe' }) })));
  });
});

async function enterManualFood(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: /Manual/ }));
  await user.type(screen.getByPlaceholderText('e.g. Chicken breast'), 'My serving');
  const calories = screen.getAllByRole('spinbutton')[0]; await user.clear(calories); await user.type(calories, '300');
}

describe('manual food has no guessed per-100g basis', () => {
  it('logs ordinary manual per-serving facts without automatically creating a reusable food', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" />);
    await enterManualFood(user);
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'My serving', sourceType: 'manual', sourceId: null, servings: 2, calories: 600 })));
    expect(mocks.createCustomFood).not.toHaveBeenCalled();
  });
  it('requires a known gram amount only for explicit reusable-food saving and normalizes once', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" />);
    await enterManualFood(user);
    await user.click(screen.getByLabelText('Save as new custom food'));
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    await user.type(screen.getByLabelText('Grams per serving'), '150');
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mocks.createCustomFood).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'My serving', calories: 200 })));
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ calories: 600 }));
  });
  it('normalizes an edited recorded snapshot using grams for the recorded amount, not the new servings', async () => {
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={recorded} />);
    await user.click(screen.getByLabelText('Save as new custom food'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText('Grams for recorded amount'), '300');
    const servings = screen.getByLabelText('Servings'); await user.clear(servings); await user.type(servings, '2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.createCustomFood).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ calories: 150, protein: 10 })));
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ calories: 600 }) }));
  });
});

describe('diary and optional reusable-food submission safety', () => {
  async function prepare(user: ReturnType<typeof userEvent.setup>) {
    await enterManualFood(user);
    await user.click(screen.getByLabelText('Save as new custom food'));
    await user.type(screen.getByLabelText('Grams per serving'), '150');
  }
  it('reports a confirmed diary save and unconfirmed catalog save without replaying either after a 500', async () => {
    mocks.createCustomFood.mockRejectedValue(new Error('HTTP 500'));
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" />);
    await prepare(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/diary.*saved.*reusable.*unconfirmed.*check custom foods/i);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.createCustomFood).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button', { name: 'Close' }).some(button => !button.hasAttribute('disabled'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
  it('also keeps an acknowledged edit from being repeated if the catalog POST fails', async () => {
    mocks.createCustomFood.mockRejectedValue(new Error('HTTP 500'));
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" editEntry={recorded} />);
    await user.click(screen.getByLabelText('Save as new custom food'));
    await user.type(screen.getByLabelText('Grams for recorded amount'), '300');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/diary.*saved.*reusable.*unconfirmed.*check custom foods/i);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.createCustomFood).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
  it('guards rapid double submit and stays busy through a slow secondary POST', async () => {
    let finish!: (value: unknown) => void;
    mocks.createCustomFood.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={onOpenChange} profileId="person" />);
    await prepare(user);
    const add = screen.getByRole('button', { name: 'Add' });
    act(() => { fireEvent.click(add); fireEvent.click(add); });
    await waitFor(() => expect(mocks.createCustomFood).toHaveBeenCalledTimes(1));
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /saving/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await act(async () => { finish({ id: 'new-food' }); });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.createCustomFood).toHaveBeenCalledTimes(1);
  });
  it('retains the draft after primary failure and makes no catalog request or automatic retry', async () => {
    mocks.save.mockRejectedValueOnce(new Error('Offline'));
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" />);
    await prepare(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/diary save could not be confirmed/i);
    expect(screen.getByDisplayValue('My serving')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.createCustomFood).not.toHaveBeenCalled();
  });
});

describe('custom recipe food logging', () => {
  it('logs two official 248kcal servings as an immutable 496kcal snapshot, not ingredient sums', async () => {
    mocks.save.mockResolvedValue({});
    const user = userEvent.setup();
    render(<AddFoodLogDialog open onOpenChange={() => {}} profileId="person" />);
    await user.click(await screen.findByRole('button', { name: /Official chicken/ }));
    expect(await screen.findByText(/248 calories per serving/)).toBeInTheDocument();
    const servings = screen.getByLabelText('Servings');
    await user.clear(servings); await user.type(servings, '2');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'recipe', sourceId: 'chicken', servings: 2, calories: 496 })));
  });
});

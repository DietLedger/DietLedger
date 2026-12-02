import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThresholdAlerts } from './threshold-alerts';
import type { DietaryProfileRecord, FoodLogEntryRecord, NutritionProfileRecord } from '@/lib/types';

const nutrients = [
  ['calories', 'kcal'], ['totalFat', 'g'], ['saturatedFat', 'g'], ['transFat', 'g'],
  ['cholesterol', 'mg'], ['sodium', 'mg'], ['totalCarbs', 'g'], ['dietaryFiber', 'g'],
  ['totalSugars', 'g'], ['addedSugars', 'g'], ['protein', 'g'], ['vitaminD', 'mcg'],
  ['calcium', 'mg'], ['iron', 'mg'], ['potassium', 'mg'],
] as const;
const person = { id: 'alice' } as NutritionProfileRecord;
const diet = {
  id: 'shared-diet', nutrientThresholds: [{ nutrient: 'sodium', dailyMax: 100, alertLevel: 'warning' }],
} as DietaryProfileRecord;
const entries = [{
  profileId: 'alice', date: '2024-02-03',
  ...Object.fromEntries(nutrients.map(([key]) => [key, 40])),
}, {
  profileId: 'alice', date: '2024-02-03',
  ...Object.fromEntries(nutrients.map(([key]) => [key, 40])),
}] as FoodLogEntryRecord[];

afterEach(cleanup);

it.each(nutrients)('alerts on canonical %s using summed snapshots and correct units', (nutrient, unit) => {
  const dietaryProfile = { ...diet, nutrientThresholds: [{ nutrient, dailyMax: 100, alertLevel: 'warning' as const }] };
  render(<ThresholdAlerts entries={entries} dietaryProfile={dietaryProfile} />);
  expect(screen.getByText(`80${unit} ${nutrient} — 80% of daily max (100${unit})`)).toBeInTheDocument();
});

it.each([['sugar', 'totalSugars'], ['fiber', 'dietaryFiber']])('supports the %s alias', (alias, canonical) => {
  const dietaryProfile = { ...diet, nutrientThresholds: [{ nutrient: alias, dailyMax: 100, alertLevel: 'warning' as const }] };
  const entry = { ...entries[0], [canonical]: 90 } as FoodLogEntryRecord;
  render(<ThresholdAlerts entries={[entry]} dietaryProfile={dietaryProfile} />);
  expect(screen.getByText(`90g ${alias} — 90% of daily max (100g)`)).toBeInTheDocument();
});

it('alerts for positive intake against an explicit zero max without a percentage or division by zero', () => {
  const dietaryProfile = { ...diet, nutrientThresholds: [{ nutrient: 'transFat', dailyMax: 0, alertLevel: 'warning' as const }] };
  const { rerender } = render(<ThresholdAlerts entries={entries} dietaryProfile={dietaryProfile} />);
  expect(screen.getByText('80g transFat — exceeds daily max (0g)')).toBeInTheDocument();
  expect(screen.queryByText(/Infinity|NaN|%/)).not.toBeInTheDocument();
  rerender(<ThresholdAlerts entries={[{ ...entries[0], transFat: 0 } as FoodLogEntryRecord]} dietaryProfile={dietaryProfile} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not interpret absent daily limits, recipe-serving maxima or density minima as daily alerts', () => {
  render(<ThresholdAlerts entries={entries} dietaryProfile={{ ...diet, nutrientThresholds: [
    { nutrient: 'transFat', perMealMax: 0, alertLevel: 'warning' },
    { nutrient: 'dietaryFiber', per1000KcalMin: 14, alertLevel: 'warning' },
    { nutrient: 'sodium', alertLevel: 'warning' },
    { nutrient: 'unknown', dailyMax: 0, alertLevel: 'warning' },
  ] }} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not apply personal targets as dietary daily maxima', () => {
  render(<ThresholdAlerts entries={entries} profile={{ ...person, sodiumMaxMg: 10 }} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not leak a dismissal between people sharing the same diet and date', () => {
  const { rerender } = render(<ThresholdAlerts entries={entries} profile={person} dietaryProfile={diet} />);
  fireEvent.click(screen.getByRole('button'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  rerender(<ThresholdAlerts entries={entries.map(e => ({ ...e, profileId: 'bob' }))} profile={{ ...person, id: 'bob' }} dietaryProfile={diet} />);
  expect(screen.getByRole('alert')).toHaveTextContent('sodium');
});

it('resets dismissal for changed dates, diets and rules, but not equivalent rerenders', () => {
  const { rerender } = render(<ThresholdAlerts entries={entries} profile={person} dietaryProfile={diet} />);
  fireEvent.click(screen.getByRole('button'));
  rerender(<ThresholdAlerts entries={[...entries]} profile={{ ...person }} dietaryProfile={{ ...diet }} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  const nextDay = entries.map(e => ({ ...e, date: '2024-02-04' }));
  rerender(<ThresholdAlerts entries={nextDay} profile={person} dietaryProfile={diet} />);
  expect(screen.getByRole('alert')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button'));
  const nextDiet = { ...diet, id: 'new-diet' };
  rerender(<ThresholdAlerts entries={nextDay} profile={person} dietaryProfile={nextDiet} />);
  expect(screen.getByRole('alert')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button'));
  rerender(<ThresholdAlerts entries={nextDay} profile={person} dietaryProfile={{ ...nextDiet, nutrientThresholds: [{ nutrient: 'sodium', dailyMax: 90, alertLevel: 'warning' }] }} />);
  expect(screen.getByRole('alert')).toHaveTextContent('89%');
});

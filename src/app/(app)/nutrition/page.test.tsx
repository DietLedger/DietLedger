import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FoodLogEntryRecord } from '@/lib/types';
import { formatDateForDB, getPeriodDates } from '@/components/nutrition/period-selector';
import NutritionPage from './page';

const state = vi.hoisted(() => ({
  id: 'a',
  error: false,
  loading: false,
  fetching: false,
  entries: [] as FoodLogEntryRecord[],
  exportPdf: vi.fn(async (_element: HTMLElement, _options: unknown) => new Blob()),
  updateProfile: vi.fn(),
  profiles: [
    { id: 'a', revision: 'a-rev', name: 'Alice', dietaryProfileId: 'd1', calorieTarget: 1800, proteinGoalG: 90, sodiumMaxMg: 1500 },
    { id: 'b', revision: 'b-rev', name: 'Bob', dietaryProfileId: 'd2', calorieTarget: 2100, proteinGoalG: 80 },
    { id: 'c', revision: 'c-rev', name: 'Casey', dietaryProfileId: null },
  ],
  diets: [
    {
      id: 'd1', name: 'Diet One', dietaryTags: ['vegan'], allergens: [],
      nutrientThresholds: [
        { nutrient: 'sodium', dailyMax: 2300, perMealMax: 500 },
        { nutrient: 'dietaryFiber', per1000KcalMin: 14 },
      ],
    },
    { id: 'd2', name: 'Diet Two', dietaryTags: ['keto'], allergens: [], nutrientThresholds: [] },
  ],
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/hooks/use-nutrition', () => ({
  useNutritionProfiles: () => ({ profiles: state.profiles, activeProfileId: state.id, refetch: vi.fn() }),
  useUpdateNutritionProfile: () => ({ mutateAsync: state.updateProfile }),
  useFoodLogByRange: () => ({ data: state.entries.filter(e => e.profileId === state.id) }),
  useWeights: () => ({ weights: [] }),
  useDeleteFoodLogEntry: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/hooks/use-dietary', () => ({
  useDietaryProfiles: () => ({
    profiles: state.diets, activeProfileId: 'd2', isError: state.error,
    isLoading: state.loading, isFetching: state.fetching,
  }),
}));
vi.mock('@/hooks/use-settings', () => ({ useAppSettings: () => ({}) }));
vi.mock('@/hooks/use-recipes', () => ({ useRecipes: () => ({}) }));
vi.mock('@/lib/pdf-export', () => ({ exportNutritionDashboard: state.exportPdf }));
vi.mock('@/components/nutrition/person-selector', () => ({ PersonSelector: () => null }));
vi.mock('@/components/nutrition/bmi-calorie-stats', () => ({ BmiCalorieStats: () => null }));
vi.mock('@/components/nutrition/calorie-summary-chart', () => ({
  CalorieSummaryChart: ({ calorieTarget }: { calorieTarget: number }) => <div>Effective {calorieTarget}</div>,
}));
vi.mock('@/components/nutrition/macro-breakdown-chart', () => ({ MacroBreakdownChart: () => null }));
vi.mock('@/components/nutrition/nutrient-trend-chart', () => ({ NutrientTrendChart: () => null }));
vi.mock('@/components/nutrition/weight-trend-chart', () => ({ WeightTrendChart: () => null }));
vi.mock('@/components/nutrition/todays-food-list', () => ({ TodaysFoodList: () => null }));
vi.mock('@/components/nutrition/most-eaten-list', () => ({ MostEatenList: () => null }));
vi.mock('@/components/nutrition/add-food-log-dialog', () => ({ AddFoodLogDialog: () => null }));
vi.mock('@/components/nutrition/energy-spike-chart', () => ({ EnergySpikeChart: () => null }));
vi.mock('@/components/nutrition/blood-pressure-chart', () => ({ BloodPressureChart: () => null }));
vi.mock('@/components/dietary/dietary-profile-editor', () => ({ DietaryProfileList: () => null }));
vi.mock('@/components/dietary/compliance-report', () => ({ ComplianceReport: () => null }));
vi.mock('@/components/nutrition/threshold-alerts', async importOriginal => {
  const { ThresholdAlerts } = await importOriginal<typeof import('@/components/nutrition/threshold-alerts')>();
  return {
    ThresholdAlerts: (props: React.ComponentProps<typeof ThresholdAlerts>) => (
      <><div>Alerts: {props.dietaryProfile?.name ?? 'none'}</div><ThresholdAlerts {...props} /></>
    ),
  };
});

afterEach(() => {
  cleanup();
  state.id = 'a';
  state.error = false;
  state.loading = false;
  state.fetching = false;
  state.entries = [];
  state.profiles[0].dietaryProfileId = 'd1';
  state.profiles[1].dietaryProfileId = 'd2';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('uses saved person diet and targets without entries, switches and fails closed, including export', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const { rerender } = render(<NutritionPage />);

  expect(screen.getByText('Alerts: Diet One')).toBeInTheDocument();
  expect(screen.getByText(/Protein goal: 90 g/)).toBeInTheDocument();
  expect(screen.getByText(/Sodium maximum: 1500 mg/)).toBeInTheDocument();
  expect(screen.getByText(/sodium.*2300/)).toBeInTheDocument();
  expect(screen.getByText('Effective 1800')).toBeInTheDocument();

  state.id = 'b';
  rerender(<NutritionPage />);
  expect(screen.getByText('Alerts: Diet Two')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
  await waitFor(() => expect(state.exportPdf).toHaveBeenCalled());
  expect(state.exportPdf.mock.calls[0]![1]).toMatchObject({ profileName: 'Bob', dietaryTags: ['keto'] });

  state.id = 'c';
  rerender(<NutritionPage />);
  expect(screen.getByText(/No diet assigned/)).toBeInTheDocument();
  expect(screen.getByText('Alerts: none')).toBeInTheDocument();

  state.id = 'a';
  state.error = true;
  rerender(<NutritionPage />);
  expect(screen.getByText(/Diet unavailable/)).toBeInTheDocument();
  expect(screen.getByText('Alerts: none')).toBeInTheDocument();

  state.error = false;
  state.loading = true;
  rerender(<NutritionPage />);
  expect(screen.getByText('Diet: Loading diet…')).toBeInTheDocument();
  expect(screen.getByText('Alerts: none')).toBeInTheDocument();

  state.loading = false;
  state.profiles[0].dietaryProfileId = 'missing';
  rerender(<NutritionPage />);
  expect(screen.getByText('Diet: Diet unavailable')).toBeInTheDocument();
  expect(screen.getByText('Alerts: none')).toBeInTheDocument();
});

it('offers a direct person-scoped Diet selector on Nutrition while retaining the Diets manager', () => {
  const { rerender } = render(<NutritionPage />);
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('d1');
  expect(screen.getByRole('option', { name: 'None' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Diets' })).toBeInTheDocument();
  state.id = 'b';
  rerender(<NutritionPage />);
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('d2');
  state.id = 'c';
  rerender(<NutritionPage />);
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('');
});

it('shows each configured diet basis without presenting serving or density rules as daily goals', () => {
  render(<NutritionPage />);
  expect(screen.getByText('sodium daily maximum: 2300 mg/day')).toBeInTheDocument();
  expect(screen.getByText('sodium maximum per current recipe serving: 500 mg')).toBeInTheDocument();
  expect(screen.getByText('dietaryFiber minimum per 1,000 kcal: 14 g')).toBeInTheDocument();
});

it('suppresses cached diet guidance, alerts and export tags during background refetch', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const { rerender } = render(<NutritionPage />);
  expect(screen.getByText('Alerts: Diet One')).toBeInTheDocument();

  state.fetching = true;
  rerender(<NutritionPage />);
  expect(screen.getByText('Diet: Loading diet…')).toBeInTheDocument();
  expect(screen.getByText('Alerts: none')).toBeInTheDocument();
  expect(screen.queryByText('Configured diet limits')).not.toBeInTheDocument();
  expect(screen.queryByText(/Diets: vegan/)).not.toBeInTheDocument();
  expect(screen.getByText(/Protein goal: 90 g/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
  await waitFor(() => expect(state.exportPdf).toHaveBeenCalled());
  expect(state.exportPdf.mock.calls[0]![1]).toMatchObject({ dietaryTags: undefined, allergens: undefined });

  state.fetching = false;
  rerender(<NutritionPage />);
  expect(screen.getByText('Alerts: Diet One')).toBeInTheDocument();
});

it('does not leak a dismissed daily alert to a second person on the same diet', () => {
  const date = formatDateForDB(new Date());
  state.profiles[1].dietaryProfileId = 'd1';
  state.entries = [
    { id: 'alice-log', name: 'Unlisted food', profileId: 'a', date, sodium: 2000, calories: 0 },
    { id: 'bob-log', name: 'Unlisted food', profileId: 'b', date, sodium: 2000, calories: 0 },
  ] as FoodLogEntryRecord[];
  const { rerender } = render(<NutritionPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('sodium');
  fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  state.id = 'b';
  rerender(<NutritionPage />);
  expect(screen.getByRole('alert')).toHaveTextContent('sodium');
});

it('exports the selected historical day, updates on another selection and uses matching filenames', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const filenames: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { filenames.push(this.download); });
  state.entries = [{ id: 'historical', name: 'Unlisted food', profileId: 'a', date: '2020-02-03', calories: 123, sodium: 2000 }] as FoodLogEntryRecord[];
  const { container } = render(<NutritionPage />);
  const dateInput = container.querySelector('input[type="date"]')!;
  fireEvent.change(dateInput, { target: { value: '2020-02-03' } });
  expect(screen.getByRole('alert')).toHaveTextContent('2,000mg sodium');
  fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
  await waitFor(() => expect(filenames).toHaveLength(1));
  expect(state.exportPdf.mock.calls[0][1]).toMatchObject({
    dateRange: new Date('2020-02-03T00:00:00').toLocaleDateString(), profileName: 'Alice', dietaryTags: ['vegan'],
  });
  expect(filenames[0]).toBe('nutrition-day-2020-02-03.pdf');
  fireEvent.change(dateInput, { target: { value: '2021-04-05' } });
  fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
  await waitFor(() => expect(filenames).toHaveLength(2));
  expect(state.exportPdf.mock.calls[1][1]).toMatchObject({ dateRange: new Date('2021-04-05T00:00:00').toLocaleDateString() });
  expect(filenames[1]).toBe('nutrition-day-2021-04-05.pdf');
});

it.each(['week', 'month', 'year'] as const)('exports the visible %s range in both header and filename', async period => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const filenames: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { filenames.push(this.download); });
  render(<NutritionPage />);
  fireEvent.click(screen.getByRole('button', { name: period[0].toUpperCase() + period.slice(1) }));
  const { start, end } = getPeriodDates(period);
  fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
  await waitFor(() => expect(filenames).toHaveLength(1));
  expect(state.exportPdf.mock.calls[0][1]).toMatchObject({ dateRange: `${start.toLocaleDateString()} – ${end.toLocaleDateString()}` });
  expect(filenames[0]).toBe(`nutrition-${period}-${formatDateForDB(start)}-to-${formatDateForDB(end)}.pdf`);
});

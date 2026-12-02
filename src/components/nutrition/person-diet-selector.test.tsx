import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DietaryProfileRecord, NutritionProfileRecord } from '@/lib/types';
import { useNutritionProfiles } from '@/hooks/use-nutrition';
import { useNutritionSelection } from '@/lib/nutrition-selection';
import { queryKeys } from '@/lib/query-keys';
import { PersonDietSelector } from './person-diet-selector';

const api = vi.hoisted(() => ({ getNutritionProfiles: vi.fn(), updateNutritionProfile: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ getApiClient: () => api }));

const alice: NutritionProfileRecord = {
  id: 'a', name: 'Alice', revision: 'revision-a', sex: 'female', birthDate: '1990-01-01', heightCm: 170,
  activityLevel: 'moderate', goalWeightKg: 65, goalDate: null, bmrEquation: 'auto', manualBmrValue: null,
  calorieTarget: 1800, proteinGoalG: 90, carbsGoalG: 220, fatGoalG: 55, fiberGoalG: 28,
  sodiumMaxMg: 1500, sugarMaxG: 0, vitaminDGoalUg: 15, calciumGoalMg: 1000, ironGoalMg: 18,
  potassiumGoalMg: 3500, dietaryProfileId: 'd1', createdAt: 'created', updatedAt: 'updated',
};
const bob = { ...alice, id: 'b', name: 'Bob', revision: 'revision-b', dietaryProfileId: null };
const diets = [{ id: 'd1', name: 'Diet One' }, { id: 'd2', name: 'Diet Two' }] as DietaryProfileRecord[];
let saved: NutritionProfileRecord[];
let clients: QueryClient[] = [];

function Harness({ pending = false, error = false, choices = diets }: { pending?: boolean; error?: boolean; choices?: DietaryProfileRecord[] }) {
  const { profiles, activeProfileId, refetch } = useNutritionProfiles();
  const profile = profiles.find(p => p.id === activeProfileId);
  return <>
    <button onClick={() => useNutritionSelection.getState().setActiveProfileId('a')}>Alice</button>
    <button onClick={() => useNutritionSelection.getState().setActiveProfileId('b')}>Bob</button>
    {profile && <>
      <p>Saved diet: {profile.dietaryProfileId ?? 'none'}</p>
      <PersonDietSelector profile={profile} diets={choices} dietsPending={pending} dietsError={error} onReload={async () => {
        const result = await refetch();
        if (result.isError) throw result.error;
        const latest = result.data?.find(p => p.id === profile.id);
        if (!latest) throw new Error('Person unavailable');
        return latest;
      }} />
    </>}
  </>;
}

function mount(props: React.ComponentProps<typeof Harness> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(client);
  const view = render(<QueryClientProvider client={client}><Harness {...props} /></QueryClientProvider>);
  return { ...view, client, rerenderHarness: (next: React.ComponentProps<typeof Harness>) => view.rerender(<QueryClientProvider client={client}><Harness {...next} /></QueryClientProvider>) };
}

beforeEach(() => {
  saved = [{ ...alice }, { ...bob }];
  useNutritionSelection.setState({ activeProfileId: 'a' });
  api.getNutritionProfiles.mockImplementation(async () => saved.map(p => ({ ...p })));
  api.updateNutritionProfile.mockImplementation(async (id, data) => {
    const next = { ...saved.find(p => p.id === id)!, ...data, revision: `${data.expectedRevision}-next` };
    saved = saved.map(p => p.id === id ? next : p);
    return next;
  });
});
afterEach(() => {
  cleanup();
  clients.forEach(client => client.clear());
  clients = [];
  vi.resetAllMocks();
});

it('saves directly, preserves every unrelated writable field, sends the loaded revision and refreshes saved guidance', async () => {
  // Real API responses also include owner metadata; do not echo read-only fields in PUT.
  saved[0] = { ...alice, userId: 'account' } as NutritionProfileRecord;
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  expect(select).toHaveValue('d1');
  fireEvent.change(select, { target: { value: 'd2' } });
  await waitFor(() => expect(screen.getByText('Saved diet: d2')).toBeInTheDocument());
  const { id, revision, createdAt, updatedAt, ...fields } = alice;
  expect(api.updateNutritionProfile).toHaveBeenCalledExactlyOnceWith('a', { ...fields, dietaryProfileId: 'd2', expectedRevision: revision });
  expect(api.getNutritionProfiles).toHaveBeenCalledTimes(2); // initial load + success invalidation, not a pre-write refetch
  expect(screen.getByRole('status')).toHaveTextContent('Diet saved');
});

it('assigns an unassigned person and clears with None without changing other people', async () => {
  mount();
  await screen.findByRole('combobox', { name: 'Diet' });
  fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Diet' }), { target: { value: 'd2' } });
  await waitFor(() => expect(screen.getByText('Saved diet: d2')).toBeInTheDocument());
  fireEvent.change(screen.getByRole('combobox', { name: 'Diet' }), { target: { value: '' } });
  await waitFor(() => expect(screen.getByText('Saved diet: none')).toBeInTheDocument());
  expect(api.updateNutritionProfile.mock.calls[1]).toMatchObject(['b', { dietaryProfileId: null, expectedRevision: 'revision-b-next' }]);
  expect(saved[0]).toEqual(alice);
});

it('keeps guidance on the saved diet and disables duplicate changes until confirmation', async () => {
  let resolve!: (p: NutritionProfileRecord) => void;
  api.updateNutritionProfile.mockImplementation(() => new Promise(r => { resolve = r; }));
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  fireEvent.change(select, { target: { value: 'd2' } });
  expect(select).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Saving');
  expect(screen.getByText('Saved diet: d1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
  expect(screen.getByRole('combobox', { name: 'Diet' })).not.toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
  expect(screen.getByRole('combobox', { name: 'Diet' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Saving');
  await waitFor(() => expect(api.updateNutritionProfile).toHaveBeenCalledTimes(1));
  await act(async () => { saved[0] = { ...alice, dietaryProfileId: 'd2', revision: 'next' }; resolve(saved[0]); });
  await waitFor(() => expect(select).not.toBeDisabled());
  expect(screen.getByText('Saved diet: d2')).toBeInTheDocument();
});

it('retains a failed choice, shows an error and supports an explicit retry after a definite rejection', async () => {
  api.updateNutritionProfile.mockRejectedValueOnce(Object.assign(new Error('Diet could not be saved'), { status: 400 }));
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  fireEvent.change(select, { target: { value: 'd2' } });
  expect(await screen.findByRole('alert')).toHaveTextContent('Diet could not be saved');
  expect(select).toHaveValue('d2');
  expect(screen.getByText('Saved diet: d1')).toBeInTheDocument();
  expect(api.updateNutritionProfile).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry diet save' }));
  await waitFor(() => expect(screen.getByText('Saved diet: d2')).toBeInTheDocument());
});

it.each([409, 500, undefined])('requires explicit reload after conflict/uncertain status %s and never overwrites a newer target', async status => {
  api.updateNutritionProfile.mockRejectedValueOnce(Object.assign(new Error('Could not save'), { status }));
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  saved[0] = { ...alice, calorieTarget: 1950, revision: 'newer' };
  fireEvent.change(select, { target: { value: 'd2' } });
  expect(await screen.findByRole('alert')).toHaveTextContent(/reload/i);
  expect(select).toHaveValue('d2');
  expect(select).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry diet save' })).not.toBeInTheDocument();
  expect(api.getNutritionProfiles).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Reload person' }));
  await waitFor(() => expect(select).not.toBeDisabled());
  expect(select).toHaveValue('d1');
  fireEvent.change(select, { target: { value: 'd2' } });
  await waitFor(() => expect(screen.getByText('Saved diet: d2')).toBeInTheDocument());
  expect(api.updateNutritionProfile.mock.calls[1]).toMatchObject(['a', { calorieTarget: 1950, expectedRevision: 'newer', dietaryProfileId: 'd2' }]);
});

it.each(['success', 'failure'])('isolates a delayed %s from the newly selected person', async outcome => {
  let resolve!: (p: NutritionProfileRecord) => void;
  let reject!: (e: Error) => void;
  api.updateNutritionProfile.mockImplementation(() => new Promise((r, e) => { resolve = r; reject = e; }));
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  fireEvent.change(select, { target: { value: 'd2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('');
  await waitFor(() => expect(api.updateNutritionProfile).toHaveBeenCalledTimes(1));
  await act(async () => {
    if (outcome === 'failure') reject(new Error('Alice failed'));
    else {
      saved[0] = { ...alice, dietaryProfileId: 'd2', revision: 'next' };
      resolve(saved[0]);
    }
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Diet' })).not.toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('');
  expect(saved[1]).toEqual(bob);
  if (outcome === 'failure') {
    fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/reload/i);
    expect(screen.getByRole('combobox', { name: 'Diet' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('d2');
  }
});

it('does not offer assignment or issue a write with no person', async () => {
  saved = [];
  mount();
  await waitFor(() => expect(api.getNutritionProfiles).toHaveBeenCalled());
  expect(screen.queryByRole('combobox', { name: 'Diet' })).not.toBeInTheDocument();
  expect(api.updateNutritionProfile).not.toHaveBeenCalled();
});

it('retains the mandatory recovery and original failed snapshot when switching away and back', async () => {
  api.updateNutritionProfile.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { status: 409 }));
  mount();
  fireEvent.change(await screen.findByRole('combobox', { name: 'Diet' }), { target: { value: 'd2' } });
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
  expect(screen.getByRole('combobox', { name: 'Diet' })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('d2');
  expect(screen.getByRole('alert')).toHaveTextContent(/reload/i);
  expect(api.getNutritionProfiles).toHaveBeenCalledTimes(1);
  expect(api.updateNutritionProfile).toHaveBeenCalledTimes(1);
});

it('reconciles a newer saved profile observed during an outstanding save instead of keeping its superseded response', async () => {
  let resolve!: (p: NutritionProfileRecord) => void;
  api.updateNutritionProfile.mockImplementation(() => new Promise(r => { resolve = r; }));
  const { client } = mount();
  fireEvent.change(await screen.findByRole('combobox', { name: 'Diet' }), { target: { value: 'd2' } });
  await waitFor(() => expect(api.updateNutritionProfile).toHaveBeenCalledTimes(1));
  // A later server writer has already changed this person's diet again. The
  // dashboard refetch sees that newer state before our original PUT returns.
  saved[0] = { ...alice, dietaryProfileId: null, revision: 'revision-newest', calorieTarget: 1950 };
  act(() => client.setQueryData(queryKeys.nutrition.profiles.all(), saved));
  await waitFor(() => expect(screen.getByText('Saved diet: none')).toBeInTheDocument());
  await act(async () => resolve({ ...alice, dietaryProfileId: 'd2', revision: 'revision-intermediate' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Diet' })).not.toBeDisabled());
  expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('');
});

it('keeps the latest confirmed choice across consecutive saves while the original list refetch remains pending', async () => {
  mount();
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  api.getNutritionProfiles.mockImplementation(() => new Promise(() => {}));
  fireEvent.change(select, { target: { value: 'd2' } });
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Diet saved'));
  expect(select).toHaveValue('d2');
  fireEvent.change(select, { target: { value: '' } });
  await waitFor(() => expect(api.updateNutritionProfile).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(select).not.toBeDisabled());
  expect(select).toHaveValue('');
  expect(api.updateNutritionProfile.mock.calls[1]).toMatchObject(['a', { expectedRevision: 'revision-a-next', dietaryProfileId: null }]);
});

it('disables unavailable choices, preserves missing assignments and does not manufacture writes', async () => {
  saved[0].dietaryProfileId = 'missing';
  const { rerenderHarness } = mount({ pending: true });
  const select = await screen.findByRole('combobox', { name: 'Diet' });
  expect(select).toHaveValue('missing');
  expect(select).toBeDisabled();
  rerenderHarness({ error: true });
  expect(select).toBeDisabled();
  expect(screen.getByText(/Diet choices unavailable/)).toBeInTheDocument();
  rerenderHarness({ choices: [] });
  expect(select).not.toBeDisabled();
  expect(select).toHaveValue('missing');
  expect(screen.getByRole('option', { name: 'Diet unavailable' })).toBeDisabled();
  expect(api.updateNutritionProfile).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: '' } });
  await waitFor(() => expect(screen.getByText('Saved diet: none')).toBeInTheDocument());
});

it('refuses unconditional writes when the loaded server does not expose a revision', async () => {
  saved[0].revision = undefined;
  mount();
  expect(await screen.findByRole('combobox', { name: 'Diet' })).toBeDisabled();
  expect(screen.getByText(/Diet assignment unavailable/)).toBeInTheDocument();
  expect(api.updateNutritionProfile).not.toHaveBeenCalled();
});

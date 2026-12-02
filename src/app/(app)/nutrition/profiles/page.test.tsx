import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProfilesPage from './page';

const state = vi.hoisted(() => ({
  update: vi.fn(),
  refetch: vi.fn(),
  fetching: false,
  profiles: [{
    id: 'p', revision: 'opaque-original' as string | undefined, name: 'Pat', sex: 'female', birthDate: null, heightCm: null,
    activityLevel: 'moderate', goalWeightKg: null, goalDate: null,
    bmrEquation: 'auto', manualBmrValue: 321, calorieTarget: 1800,
    proteinGoalG: 90, carbsGoalG: 140, fatGoalG: 60, fiberGoalG: 25,
    sodiumMaxMg: 2000, sugarMaxG: 30, vitaminDGoalUg: 20, calciumGoalMg: 900,
    ironGoalMg: 18, potassiumGoalMg: 3000, dietaryProfileId: 'd',
  }],
}));

vi.mock('@/hooks/use-nutrition', () => ({
  useNutritionProfiles: () => ({ profiles: state.profiles, refetch: state.refetch }),
  useCreateNutritionProfile: () => ({ mutateAsync: vi.fn() }),
  useUpdateNutritionProfile: () => ({ mutateAsync: state.update }),
  useDeleteNutritionProfile: () => ({ mutateAsync: vi.fn() }),
  useLogWeight: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/hooks/use-dietary', () => ({
  useDietaryProfiles: () => ({
    profiles: [{ id: 'd', name: 'Diet A' }],
    isLoading: false, isError: false, isFetching: state.fetching,
  }),
}));
vi.mock('@/lib/api-client', () => ({ getApiClient: () => ({ getWeightByProfile: async () => [] }) }));
vi.mock('@/hooks/use-unit-system', async importOriginal => ({
  ...await importOriginal<typeof import('@/hooks/use-unit-system')>(),
  useUnitSystem: () => ({ system: 'metric' }),
}));
vi.mock('@/components/nutrition/profile-card', () => ({
  ProfileCard: ({ onEdit, dietName }: { onEdit: () => void; dietName: string }) => (
    <div><span>{dietName}</span><button onClick={onEdit}>Edit person</button></div>
  ),
}));

afterEach(() => {
  cleanup();
  state.fetching = false;
  state.profiles = [{ ...state.profiles[0], name: 'Pat', revision: 'opaque-original' }];
  vi.clearAllMocks();
});

it('preserves phone targets and nonedited values on rename, and clears only explicitly blanked targets', async () => {
  state.update.mockResolvedValue({});
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'Renamed' } });
  expect(screen.getByLabelText('Protein goal (g/day)')).toHaveValue(90);
  fireEvent.change(screen.getByLabelText('Fiber goal (g/day)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(state.update).toHaveBeenCalled());
  expect(state.update.mock.calls[0][0].data).toMatchObject({
    name: 'Renamed', manualBmrValue: 321, proteinGoalG: 90, carbsGoalG: 140,
    fatGoalG: 60, fiberGoalG: null, sodiumMaxMg: 2000, sugarMaxG: 30,
    vitaminDGoalUg: 20, calciumGoalMg: 900, ironGoalMg: 18, potassiumGoalMg: 3000,
  });
  expect(state.update.mock.calls[0][0].data).not.toHaveProperty('dietaryProfileId');
});

it('sends an explicit null when the person diet is changed to None', async () => {
  state.update.mockResolvedValue({});
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByLabelText('Diet'), { target: { value: 'none' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.update).toHaveBeenCalled());
  expect(state.update.mock.calls[0][0].data.dietaryProfileId).toBeNull();
  expect(state.update.mock.calls[0][0].data.expectedRevision).toBe('opaque-original');
});

it('holds a changed diet assignment until the refresh completes', () => {
  const { rerender } = render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByLabelText('Diet'), { target: { value: 'none' } });
  state.fetching = true;
  rerender(<ProfilesPage />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByText(/Wait for diet choices/)).toBeInTheDocument();
  state.fetching = false;
  rerender(<ProfilesPage />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('disables diet changes while refreshing, without preventing target preservation', async () => {
  state.update.mockResolvedValue({});
  const { rerender } = render(<ProfilesPage />);
  expect(screen.getByText('Diet A')).toBeInTheDocument();
  state.fetching = true;
  rerender(<ProfilesPage />);
  expect(screen.getByText('Loading diet…')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Edit person'));
  expect(screen.getByLabelText('Diet')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.update).toHaveBeenCalled());
  expect(state.update.mock.calls[0][0].data).toMatchObject({ proteinGoalG: 90, fiberGoalG: 25 });
  expect(state.update.mock.calls[0][0].data).not.toHaveProperty('dietaryProfileId');
});


it('submits the originally loaded revision even after the query receives a newer person', async () => {
  state.update.mockResolvedValue({});
  const { rerender } = render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'My draft' } });
  state.profiles = [{ ...state.profiles[0], name: 'Phone edit', revision: 'opaque-newer' }];
  rerender(<ProfilesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledTimes(1));
  expect(state.update.mock.calls[0][0]).toMatchObject({ id: 'p', data: { name: 'My draft', expectedRevision: 'opaque-original' } });
  expect(state.refetch).not.toHaveBeenCalled();
});

it('retains a conflicted draft without retry, and reloads only after explicit discard and review', async () => {
  state.update.mockRejectedValue(Object.assign(new Error('Person was changed on another client.'), { status: 409, code: 'profile_conflict' }));
  const { rerender } = render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'My draft' } });
  fireEvent.change(screen.getByLabelText('Diet'), { target: { value: 'none' } });
  fireEvent.change(screen.getByLabelText('Protein goal (g/day)'), { target: { value: '99' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed.*reload.*review/i);
  expect(screen.getByPlaceholderText('Enter name')).toHaveValue('My draft');
  expect(screen.getByLabelText('Protein goal (g/day)')).toHaveValue(99);
  expect(screen.getByLabelText('Diet')).toHaveValue('none');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(state.update).toHaveBeenCalledTimes(1);
  expect(state.refetch).not.toHaveBeenCalled();

  state.profiles = [{ ...state.profiles[0], name: 'Phone edit', revision: 'opaque-newer' }];
  rerender(<ProfilesPage />);
  expect(screen.getByPlaceholderText('Enter name')).toHaveValue('My draft');
  state.refetch.mockResolvedValueOnce({ data: state.profiles, isError: false });
  fireEvent.click(screen.getByRole('button', { name: /Reload and review.*discard draft/i }));
  await waitFor(() => expect(screen.getByPlaceholderText('Enter name')).toHaveValue('Phone edit'));
  expect(screen.getByLabelText('Diet')).toHaveValue('d');
  expect(screen.getByLabelText('Protein goal (g/day)')).toHaveValue(90);
  expect(state.update).toHaveBeenCalledTimes(1);
  state.update.mockResolvedValueOnce({});
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledTimes(2));
  expect(state.update.mock.calls[1][0].data.expectedRevision).toBe('opaque-newer');
});

it('keeps the draft and conflict blocked if an explicit reload fails', async () => {
  state.update.mockRejectedValue(Object.assign(new Error('profile_conflict'), { code: 'profile_conflict' }));
  state.refetch.mockResolvedValueOnce({ isError: true, error: new Error('Reload unavailable') });
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'Retain me' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: /Reload and review.*discard draft/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Reload unavailable'));
  expect(screen.getByPlaceholderText('Enter name')).toHaveValue('Retain me');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(state.update).toHaveBeenCalledTimes(1);
});

it('recognizes the Go conflict message when the current adapter discards HTTP/code metadata', async () => {
  state.update.mockRejectedValue(new Error('profile has changed; reload before saving'));
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'Stale draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed.*reload.*review/i);
  expect(screen.getByPlaceholderText('Enter name')).toHaveValue('Stale draft');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(state.update).toHaveBeenCalledTimes(1);
  expect(state.refetch).not.toHaveBeenCalled();
});

it('shows other save errors and retains fields without an unhandled rejection or retry', async () => {
  state.update.mockRejectedValue(new Error('Network unavailable'));
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  fireEvent.change(screen.getByPlaceholderText('Enter name'), { target: { value: 'Retry later' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');
  expect(screen.getByPlaceholderText('Enter name')).toHaveValue('Retry later');
  expect(state.update).toHaveBeenCalledTimes(1);
  expect(state.refetch).not.toHaveBeenCalled();
});

it('remains compatible with an older server but does not claim conflict protection', async () => {
  state.profiles = [{ ...state.profiles[0], revision: undefined }];
  state.update.mockResolvedValue({});
  render(<ProfilesPage />);
  fireEvent.click(screen.getByText('Edit person'));
  expect(screen.getByText(/server.*does not.*conflict protection/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledTimes(1));
  expect(state.update.mock.calls[0][0].data).not.toHaveProperty('expectedRevision');
});

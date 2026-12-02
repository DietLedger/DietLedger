'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useUpdateNutritionProfile } from '@/hooks/use-nutrition';
import { PERSON_TARGETS } from '@/lib/person-targets';
import type { DietaryProfileRecord, NutritionProfileRecord } from '@/lib/types';
import { Button } from '@/components/ui/button';

interface Props {
  profile: NutritionProfileRecord;
  diets: DietaryProfileRecord[];
  dietsPending: boolean;
  dietsError: boolean;
  onReload: () => Promise<NutritionProfileRecord>;
}

interface Draft {
  snapshot: NutritionProfileRecord;
  choice: string;
  busy: boolean;
  error: string;
  needsReload: boolean;
  status: string;
  supersededRevisions?: string[];
}

export function PersonDietSelector({ profile, diets, dietsPending, dietsError, onReload }: Props) {
  const id = useId();
  const update = useUpdateNutritionProfile();
  // These are person-scoped editor drafts, not saved dashboard data. Keeping
  // them across switches also retains pending locks and mandatory recovery.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const locks = useRef(new Set<string>());
  const draft = drafts[profile.id] ?? {
    snapshot: profile, choice: profile.dietaryProfileId ?? '',
    busy: false, error: '', needsReload: false, status: '',
  };
  const { snapshot, choice, busy, error, needsReload, status } = draft;

  useEffect(() => {
    setDrafts(previous => {
      const current = previous[profile.id];
      // Reconcile updates observed while saving once saving finishes. Never
      // rebase failed drafts, or roll a confirmed result back to the old cache
      // before invalidation finishes. Revisions are opaque equality tokens.
      if (!current || current.busy || current.error || current.snapshot === profile ||
        current.supersededRevisions?.includes(profile.revision ?? '')) return previous;
      return { ...previous, [profile.id]: {
        ...current, snapshot: profile, choice: profile.dietaryProfileId ?? '', supersededRevisions: undefined,
      } };
    });
  }, [profile, busy, error, draft.supersededRevisions]);

  const supported = !!snapshot.revision && snapshot.dietaryProfileId !== undefined;
  const disabled = busy || dietsPending || dietsError || needsReload || !supported;
  function putDraft(personId: string, next: Draft) {
    setDrafts(previous => ({ ...previous, [personId]: next }));
  }
  function finish(personId: string) {
    locks.current.delete(personId);
    setDrafts(previous => ({ ...previous, [personId]: { ...previous[personId], busy: false } }));
  }

  async function save(next: string) {
    if (disabled || locks.current.has(snapshot.id)) return;
    if (next === (snapshot.dietaryProfileId ?? '')) {
      putDraft(snapshot.id, { ...draft, choice: next, error: '', status: '' });
      return;
    }
    locks.current.add(snapshot.id);
    putDraft(snapshot.id, { ...draft, choice: next, busy: true, error: '', status: 'Saving diet…' });
    try {
      // PUT replaces nullable fields. Sending only dietaryProfileId would clear
      // this person's targets, so preserve every writable field from the draft.
      const saved = await update.mutateAsync({ id: snapshot.id, data: {
        name: snapshot.name,
        sex: snapshot.sex,
        birthDate: snapshot.birthDate,
        heightCm: snapshot.heightCm,
        activityLevel: snapshot.activityLevel,
        goalWeightKg: snapshot.goalWeightKg,
        goalDate: snapshot.goalDate,
        bmrEquation: snapshot.bmrEquation,
        manualBmrValue: snapshot.manualBmrValue,
        calorieTarget: snapshot.calorieTarget,
        ...Object.fromEntries(PERSON_TARGETS.map(([key]) => [key, snapshot[key]])),
        dietaryProfileId: next || null,
        expectedRevision: snapshot.revision,
      } });
      if (saved.id !== snapshot.id || saved.dietaryProfileId !== (next || null) || !saved.revision) {
        throw new Error('Diet save could not be confirmed.');
      }
      putDraft(snapshot.id, {
        ...draft, snapshot: saved, choice: next, error: '', needsReload: false,
        status: 'Diet saved.', busy: true,
        supersededRevisions: [...(draft.supersededRevisions ?? []), snapshot.revision!],
      });
    } catch (cause) {
      const failure = cause as { status?: number; code?: string };
      const conflict = failure?.status === 409 || failure?.code === 'profile_conflict';
      const uncertain = failure?.status === undefined || failure.status >= 500;
      putDraft(snapshot.id, {
        ...draft, choice: next, busy: true, needsReload: conflict || uncertain, status: '',
        error: conflict
          ? 'This person changed on the server. Your choice is retained. Reload and review before saving again.'
          : `${cause instanceof Error ? cause.message : 'Could not save diet.'}${uncertain ? ' Reload and review the saved person before trying again.' : ''}`,
      });
    } finally {
      finish(snapshot.id);
    }
  }

  async function reload() {
    if (locks.current.has(snapshot.id)) return;
    locks.current.add(snapshot.id);
    putDraft(snapshot.id, { ...draft, busy: true, status: 'Reloading person…' });
    try {
      const latest = await onReload();
      if (latest.id !== snapshot.id) throw new Error('Person unavailable.');
      putDraft(snapshot.id, {
        snapshot: latest, choice: latest.dietaryProfileId ?? '', busy: true, needsReload: false, error: '',
        status: 'Person reloaded. Review the diet before choosing again.',
        supersededRevisions: latest.revision !== snapshot.revision
          ? [...(draft.supersededRevisions ?? []), snapshot.revision!]
          : draft.supersededRevisions,
      });
    } catch (cause) {
      putDraft(snapshot.id, { ...draft, busy: true, status: '', error: cause instanceof Error ? cause.message : 'Could not reload person.' });
    } finally {
      finish(snapshot.id);
    }
  }

  return <div className="min-w-0 w-full sm:w-auto space-y-1">
    <label htmlFor={id} className="block text-sm font-medium">Diet</label>
    <select id={id} value={choice} disabled={disabled} onChange={event => void save(event.target.value)}
      className="h-9 w-full sm:w-52 rounded-md border bg-background px-2 text-sm disabled:opacity-60" aria-describedby={`${id}-feedback`}>
      <option value="">None</option>
      {choice && !diets.some(diet => diet.id === choice) && <option value={choice} disabled>Diet unavailable</option>}
      {diets.map(diet => <option key={diet.id} value={diet.id}>{diet.name}</option>)}
    </select>
    <div id={`${id}-feedback`} className="text-sm">
      {dietsPending && <p>Loading diet choices…</p>}
      {dietsError && !dietsPending && <p>Diet choices unavailable. Refresh to try again.</p>}
      {!supported && <p>Diet assignment unavailable. Reload or update the server.</p>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {error && (needsReload
        ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void reload()}>Reload person</Button>
        : <Button variant="outline" size="sm" disabled={disabled} onClick={() => void save(choice)}>Retry diet save</Button>)}
    </div>
  </div>;
}

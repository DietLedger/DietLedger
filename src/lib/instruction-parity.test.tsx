import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildInstructionUpdate, computeInstructionGroupUpdate } from '@/hooks/use-recipes';
import { instructionSlots, parseInstructions, type Recipe } from '@/lib/recipe-types';
import RecipeRenderer from '@/components/recipe-renderer';

describe('instruction parity', () => {
  const steps = [
    { id: 'a', text: 'First', groupId: 'g' },
    { id: 'b', text: 'Second', groupId: null },
    { id: 'c', text: 'Third', groupId: 'g' },
  ];
  const groups = [{ id: 'g', title: 'Prep', extra: 'keep' }];
  const recipe: Recipe = { id: 'r', name: 'Test', servings: 1, servingName: 'serving', createdAt: '', updatedAt: '', ingredients: [], ingredientGroups: [], instructionSteps: steps, instructionGroups: groups };
  it('clears the final step with the supported wire value', () => {
    expect(buildInstructionUpdate(recipe, { instructionSteps: [] }).instructions).toBe('');
  });
  it('does not reorder selected non-adjacent steps while grouping', () => {
    expect(computeInstructionGroupUpdate(recipe, ['a', 'c'], 'New').instructionSteps.map(s => s.id)).toEqual(['a', 'b', 'c']);
  });
  it('reads legacy absent text as empty', () => {
    expect(parseInstructions('{"steps":[{"id":"a"}],"groups":[]}').steps[0].text).toBe('');
  });
  it('keeps editor slots in serialized order including unknown groups', () => {
    const mixed = [...steps, { id: 'd', text: 'Fourth', groupId: 'missing' }, { id: 'e', text: 'Fifth', groupId: 'missing' }];
    const slots = instructionSlots(mixed, groups);
    expect(slots.flatMap(s => s.type === 'group' ? s.items : [s.step]).map(s => s.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(slots.filter(s => s.type === 'group')).toHaveLength(2);
  });
  it('retains legacy array metadata on instruction edits', () => {
    const parsed = parseInstructions('[{"id":"a","text":"First","groupId":"g","note":"keep"}]');
    expect(parsed.steps[0]).toMatchObject({ id: 'a', text: 'First', groupId: 'g', note: 'keep' });
  });
  it('renders interleaved groups in array order, including repeated labels', () => {
    render(<RecipeRenderer recipe={{ name: 'Test', servings: 1, servingName: 'serving', ingredients: [], ingredientGroups: [], instructionSteps: steps, instructionGroups: groups }} />);
    const first = screen.getByText('First');
    const second = screen.getByText('Second');
    const third = screen.getByText('Third');
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(second.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText('Prep')).toHaveLength(2);
  });
});

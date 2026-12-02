import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VersionDetail } from '@hr/shared';
import { TagsForm } from './TagsForm';

const parsed: VersionDetail = {
  id: 'v1',
  policyId: 'p1',
  versionLabel: 'v1',
  status: 'parsed',
  effectiveFrom: null,
  effectiveTo: null,
  appliesTo: { states: [], grades: [], employmentTypes: [], minTenureMonths: null },
  sourceFileName: 'leave.pdf',
  createdAt: '2026-12-01T10:00:00Z',
  createdBy: { id: 'u1', name: 'Vikram Rao' },
  approvedBy: null,
  approvedAt: null,
  ingestionError: null,
  processing: false,
  policy: { id: 'p1', name: 'Leave Policy', topic: 'leave', kind: 'document' },
  tagSuggestion: {
    source: 'heuristic',
    versionLabel: '2026.1',
    effectiveFrom: '2026-04-01',
    appliesTo: { states: ['MH'], grades: [], employmentTypes: ['permanent'], minTenureMonths: null },
    notes: 'Check every field before confirming.',
  },
  parseStats: null,
  clauseCount: 12,
  tests: [],
  canManage: true,
};

describe('TagsForm', () => {
  it('starts from the suggestion and says where it came from', () => {
    render(<TagsForm version={parsed} submitLabel="Confirm" submitting={false} error={null} onSubmit={vi.fn()} />);
    expect(screen.getByText('Suggested from the document text')).toBeInTheDocument();
    expect(screen.getByLabelText('Version label')).toHaveValue('2026.1');
    expect(screen.getByLabelText('Effective from')).toHaveValue('2026-04-01');
    expect(screen.getByText('Maharashtra')).toBeInTheDocument();
    expect(screen.getByLabelText('Permanent')).toBeChecked();
  });

  it('submits the edited scope, normalising grades', () => {
    const onSubmit = vi.fn();
    render(<TagsForm version={parsed} submitLabel="Confirm" submitting={false} error={null} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Add a state'), { target: { value: 'KA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Maharashtra' }));
    fireEvent.change(screen.getByLabelText('Grades'), { target: { value: 'g3, G4  g5' } });
    fireEvent.click(screen.getByLabelText('Fixed-term'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSubmit).toHaveBeenCalledWith({
      versionLabel: '2026.1',
      effectiveFrom: '2026-04-01',
      appliesTo: { states: ['KA'], grades: ['G3', 'G4', 'G5'], employmentTypes: ['permanent', 'fixed_term'], minTenureMonths: null },
    });
  });

  it('shows "All states" when no state is selected', () => {
    render(
      <TagsForm
        version={{ ...parsed, tagSuggestion: { ...parsed.tagSuggestion!, appliesTo: { ...parsed.tagSuggestion!.appliesTo, states: [] } } }}
        submitLabel="Confirm"
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByText('All states')).toBeInTheDocument();
  });
});

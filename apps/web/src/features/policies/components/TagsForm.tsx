import { useState, type FormEvent } from 'react';
import { Sparkles, X } from 'lucide-react';
import { EMPLOYMENT_TYPES, INDIAN_STATES, stateName, type ConfirmTagsRequest, type VersionDetail } from '@hr/shared';
import { EMPLOYMENT_TYPE_LABELS as TYPE_LABELS } from '@/app/labels';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';

/** Starts from the AI suggestion for a freshly parsed version, otherwise from the confirmed tags. */
function initialValues(version: VersionDetail) {
  const s = version.status === 'parsed' ? version.tagSuggestion : null;
  const scope = s?.appliesTo ?? version.appliesTo;
  return {
    versionLabel: (s?.versionLabel ?? version.versionLabel) || '',
    effectiveFrom: s?.effectiveFrom ?? version.effectiveFrom ?? '',
    states: scope.states,
    grades: scope.grades.join(', '),
    employmentTypes: scope.employmentTypes,
    minTenureMonths: scope.minTenureMonths?.toString() ?? '',
  };
}

export function TagsForm({
  version,
  submitLabel,
  submitting,
  error,
  onSubmit,
  onCancel,
}: {
  version: VersionDetail;
  submitLabel: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (body: ConfirmTagsRequest) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState(() => initialValues(version));
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((v) => ({ ...v, [key]: value }));
  const suggestion = version.status === 'parsed' ? version.tagSuggestion : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit({
      versionLabel: values.versionLabel.trim(),
      effectiveFrom: values.effectiveFrom,
      appliesTo: {
        states: values.states,
        grades: values.grades.split(/[,\s]+/).map((g) => g.trim().toUpperCase()).filter(Boolean),
        employmentTypes: values.employmentTypes,
        minTenureMonths: values.minTenureMonths === '' ? null : Number(values.minTenureMonths),
      },
    });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {suggestion && (
        <Alert variant={suggestion.source === 'ai' ? 'default' : 'warning'}>
          <Sparkles />
          <AlertTitle>{suggestion.source === 'ai' ? 'Suggested by AI' : 'Suggested from the document text'}</AlertTitle>
          <AlertDescription>
            <p>Check each field before confirming. These tags decide which employees get answers from this version.</p>
            {suggestion.notes && <p className="text-muted-foreground">{suggestion.notes}</p>}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="versionLabel">Version label</Label>
          <Input id="versionLabel" required maxLength={40} value={values.versionLabel} onChange={(e) => set('versionLabel', e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="effectiveFrom">Effective from</Label>
          <Input id="effectiveFrom" type="date" required value={values.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">States</legend>
        <div className="flex flex-wrap items-center gap-2">
          {values.states.length === 0 && <span className="text-sm text-muted-foreground">All states</span>}
          {values.states.map((code) => (
            <span key={code} className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs">
              {stateName(code)}
              <button
                type="button"
                aria-label={`Remove ${stateName(code)}`}
                className="text-muted-foreground hover:text-foreground"
                onClick={() => set('states', values.states.filter((s) => s !== code))}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
        <NativeSelect
          aria-label="Add a state"
          value=""
          className="max-w-xs"
          onChange={(e) => e.target.value && set('states', [...values.states, e.target.value].sort())}
        >
          <option value="">Add a state…</option>
          {INDIAN_STATES.filter((s) => !values.states.includes(s.code)).map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="grades">Grades</Label>
          <Input id="grades" placeholder="All grades" value={values.grades} onChange={(e) => set('grades', e.target.value)} />
          <p className="text-xs text-muted-foreground">Comma-separated, e.g. G3, G4. Leave empty for all grades.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="minTenure">Minimum tenure (months)</Label>
          <Input
            id="minTenure"
            type="number"
            min={0}
            max={600}
            placeholder="None"
            value={values.minTenureMonths}
            onChange={(e) => set('minTenureMonths', e.target.value)}
          />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Employee types</legend>
        <div className="flex flex-wrap gap-4">
          {EMPLOYMENT_TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={values.employmentTypes.includes(type)}
                onChange={(e) =>
                  set(
                    'employmentTypes',
                    e.target.checked ? [...values.employmentTypes, type] : values.employmentTypes.filter((t) => t !== type),
                  )
                }
              />
              {TYPE_LABELS[type]}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Leave all unticked if the policy applies to every employee type.</p>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={submitting || !values.versionLabel.trim() || !values.effectiveFrom}>
          {submitting ? 'Saving…' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

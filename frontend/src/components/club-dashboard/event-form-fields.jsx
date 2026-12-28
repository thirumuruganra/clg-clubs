import React from 'react';
import { FieldMessage } from '../ui/field-message';
import { Label } from '../ui/label';
import { DESCRIPTION_WORD_LIMIT, countWords } from '../../lib/eventForm';

// `checked:bg-primary` matters: without it a plain background class also covers the ticked state.
export const CHECKBOX_CLASS = 'shrink-0 cursor-pointer rounded-sm border border-border-strong bg-surface-panel text-primary checked:border-primary checked:bg-primary focus:ring-primary';

export function DescriptionWordCount({ description }) {
  const words = countWords(description);

  return (
    <FieldMessage className="mt-1" tone={words > DESCRIPTION_WORD_LIMIT ? 'error' : 'neutral'}>
      {words}/{DESCRIPTION_WORD_LIMIT} words
    </FieldMessage>
  );
}

export function EventCheckbox({ id, label, checked, onChange }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <input type="checkbox" id={id} checked={checked} onChange={(event) => onChange(event.target.checked)} className={`${CHECKBOX_CLASS} size-4`} />
      <Label htmlFor={id} className="text-sm">{label}</Label>
    </div>
  );
}

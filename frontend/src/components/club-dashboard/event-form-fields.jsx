import React from 'react';
import { FieldMessage } from '../ui/field-message';
import { Label } from '../ui/label';
import { DESCRIPTION_WORD_LIMIT, countWords } from '../../lib/eventForm';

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
      <input type="checkbox" id={id} checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 cursor-pointer rounded-full border border-border-subtle bg-surface-muted text-primary focus:ring-2 focus:ring-primary" />
      <Label htmlFor={id} className="text-sm">{label}</Label>
    </div>
  );
}

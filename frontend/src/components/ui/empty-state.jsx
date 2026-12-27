import React from 'react';
import { Button } from './button';

export function EmptyState({ icon = 'inbox', title, description, actionLabel, onAction }) {
  return (
    <div className="bento-card flex flex-col items-center gap-2 py-8 text-center">
      <span className="material-symbols-outlined icon-lg text-text-secondary" aria-hidden="true">{icon}</span>
      <h2 className="text-xl font-semibold text-text-primary text-balance">{title}</h2>
      <p className="max-w-md text-sm text-text-secondary text-pretty">{description}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" onClick={onAction} className="mt-2">
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

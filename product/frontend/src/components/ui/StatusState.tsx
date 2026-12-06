import type { ReactNode } from 'react';

import { cn } from '../../utils/classNames';

// Reuse one status component for loading, empty, and error states.
type StatusVariant = 'loading' | 'error' | 'empty';

interface StatusStateProps {
  variant: StatusVariant;
  title: string;
  description: string;
  action?: ReactNode;
}

export function StatusState({
  variant,
  title,
  description,
  action,
}: StatusStateProps) {
  return (
    <div className={cn('status-state', `status-state--${variant}`)}>
      <div className="status-state__icon" aria-hidden="true">
        {variant === 'loading' ? '…' : variant === 'error' ? '!' : '○'}
      </div>
      <div className="status-state__content">
        <h3>{title}</h3>
        <p>{description}</p>
        {action ? <div className="status-state__action">{action}</div> : null}
      </div>
    </div>
  );
}

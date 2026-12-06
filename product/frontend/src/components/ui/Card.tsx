import type { PropsWithChildren, ReactNode } from 'react';

import { cn } from '../../utils/classNames';

// Cards provide a common frame for content blocks throughout the frontend.
interface CardProps extends PropsWithChildren {
  className?: string;
  title?: string;
  description?: string;
  footer?: ReactNode;
  padding?: 'md' | 'lg';
}

export function Card({
  children,
  className,
  title,
  description,
  footer,
  padding = 'md',
}: CardProps) {
  return (
    <section className={cn('card', `card--${padding}`, className)}>
      {title || description ? (
        <header className="card__header">
          {title ? <h2 className="card__title">{title}</h2> : null}
          {description ? <p className="card__description">{description}</p> : null}
        </header>
      ) : null}

      {/* A card whose content is entirely in its header should not leave an
          empty panel below it. */}
      {children ? <div className="card__body">{children}</div> : null}

      {footer ? <footer className="card__footer">{footer}</footer> : null}
    </section>
  );
}

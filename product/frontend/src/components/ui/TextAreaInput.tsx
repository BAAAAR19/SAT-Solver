import type { TextareaHTMLAttributes } from 'react';

import { cn } from '../../utils/classNames';

// This textarea wrapper keeps labels, hints, and errors aligned.
interface TextAreaInputProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helperText?: string;
  error?: string;
}

export function TextAreaInput({
  label,
  helperText,
  error,
  className,
  ...props
}: TextAreaInputProps) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <textarea
        {...props}
        className={cn('field__control', 'field__control--textarea', className)}
        aria-invalid={Boolean(error)}
      />
      <span className={cn('field__hint', error && 'field__hint--error')}>
        {error || helperText}
      </span>
    </label>
  );
}

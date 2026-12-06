import type { SelectHTMLAttributes } from 'react';

import { cn } from '../../utils/classNames';

// Wrap the native select so labels and hints stay consistent.
interface SelectOption {
  value: string;
  label: string;
}

interface SelectInputProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label: string;
  helperText?: string;
  error?: string;
  options: SelectOption[];
}

export function SelectInput({
  label,
  helperText,
  error,
  options,
  className,
  ...props
}: SelectInputProps) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select
        {...props}
        className={cn('field__control', 'field__control--select', className)}
        aria-invalid={Boolean(error)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className={cn('field__hint', error && 'field__hint--error')}>
        {error || helperText}
      </span>
    </label>
  );
}

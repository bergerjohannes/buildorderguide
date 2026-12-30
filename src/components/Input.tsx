"use client";

import React, { useId } from "react";

interface InputProps {
  type?: 'text' | 'textarea' | 'number' | 'email' | 'password';
  value: string | number;
  onChange: (value: string | number) => void;
  onBlur?: () => void;
  placeholder?: string;
  label?: string;
  rows?: number;
  className?: string;
  min?: number;
  autoComplete?: string;
  required?: boolean;
  disabled?: boolean;
}

export default function Input({
  type = 'text',
  value,
  onChange,
  onBlur,
  placeholder,
  label,
  rows = 3,
  className = '',
  min,
  autoComplete,
  required,
  disabled,
}: InputProps) {
  const inputID = useId();
  const baseClasses = "bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground text-foreground transition-colors";
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (type === 'number') {
      onChange(parseInt(e.target.value) || 0);
    } else {
      onChange(e.target.value);
    }
  };

  const getInputClasses = () => {
    if (type === 'number') {
      return `w-16 px-2 py-1 text-sm ${baseClasses} ${className}`;
    }
    return `w-full px-3 py-2 md:py-3 ${baseClasses} ${className}`;
  };

  return (
    <div>
      {label && (
        <label htmlFor={inputID} className="block text-sm font-medium text-foreground mb-1 text-pretty">
          {label}
        </label>
      )}
      {type === 'textarea' ? (
        <textarea
          id={inputID}
          value={value as string}
          onChange={handleChange}
          onBlur={onBlur}
          placeholder={placeholder}
          rows={rows}
          required={required}
          disabled={disabled}
          className={`${getInputClasses()} resize-none`}
        />
      ) : (
        <input
          id={inputID}
          type={type}
          value={value}
          onChange={handleChange}
          onBlur={onBlur}
          placeholder={placeholder}
          min={min}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          className={getInputClasses()}
        />
      )}
    </div>
  );
}

"use client";

import React from "react";
import Combobox from "./Combobox";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface StepSelectProps {
  // Describes the select to screen readers
  label: string;
  value: string;
  options: SelectOption[];
  currentLabel?: string;
  onChange: (value: string) => void;
  className: string;
}

// Older builds contain values that can't be picked anymore. These are listed as
// well, so they stay visible and only change when the author picks another one.
export default function StepSelect({
  label,
  value,
  options,
  currentLabel = value,
  onChange,
  className,
}: StepSelectProps) {
  const selectedOption = options.find((option) => option.value === value);
  const listedOptions = selectedOption
    ? options
    : [{ value, label: currentLabel }, ...options];

  return (
    <Combobox
      ariaLabel={label}
      value={value}
      options={listedOptions}
      onChange={(nextValue) => {
        if (nextValue !== value) onChange(nextValue);
      }}
      displayText={selectedOption?.label ?? currentLabel}
      className={className}
      triggerClassName="px-1.5 py-1 text-xs bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default"
      menuClassName="mt-1 min-w-full w-max max-w-64"
      optionClassName="px-2 py-1.5 text-xs"
      chevronClassName="w-3 h-3"
    />
  );
}

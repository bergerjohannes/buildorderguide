"use client";

import React, { useId } from "react";
import Image from "next/image";
import Combobox from "./Combobox";
import { getOptionLabel } from "@/lib/optionSearch";

interface DropdownOption {
  value: string;
  label?: string;
  icon?: string;
}

interface DropdownProps {
  value: string | undefined;
  onChange: (value: string) => void;
  options: DropdownOption[];
  label?: string;
  placeholder?: string;
  className?: string;
}

export default function Dropdown({
  value,
  onChange,
  options,
  label,
  placeholder = "Select option",
  className = '',
}: DropdownProps) {
  const inputID = useId();
  const selectedOption = options.find(option => option.value === value);

  return (
    <div className={className}>
      {label && (
        <label
          htmlFor={inputID}
          className="block text-sm font-medium text-foreground mb-1 px-3 text-pretty"
        >
          {label}
        </label>
      )}

      <Combobox
        value={value}
        onChange={onChange}
        options={options}
        inputID={inputID}
        ariaLabel={label ?? placeholder}
        displayText={selectedOption ? getOptionLabel(selectedOption) : placeholder}
        icon={selectedOption && <OptionIcon option={selectedOption} />}
        triggerClassName="w-full px-3 py-2 md:py-3 bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default hover:shadow-hover transition-all duration-300"
        inputClassName="font-medium"
        menuClassName="right-0 mt-2"
        optionClassName="p-3"
        renderOption={(option) => (
          <>
            <OptionIcon option={option} />
            <span>{getOptionLabel(option)}</span>
          </>
        )}
      />
    </div>
  );
}

function OptionIcon({ option }: { option: DropdownOption }) {
  if (!option.icon) return null;

  return (
    <div className="w-7 h-7 -my-0.5 shrink-0 rounded-full bg-badge dark:ring-1 dark:ring-inset dark:ring-foreground/10 flex items-center justify-center mr-2">
      <Image
        src={option.icon}
        alt=""
        width={16}
        height={16}
        className="w-4 h-4"
        onError={(e) => {
          e.currentTarget.src = "/images/Civs/generic.png";
        }}
      />
    </div>
  );
}

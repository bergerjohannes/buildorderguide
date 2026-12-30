"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  filterOptions,
  getOptionLabel,
  SearchableOption,
} from "@/lib/optionSearch";

type ComboboxState =
  | { type: "closed" }
  | {
      type: "open";
      query: string;
      activeIndex: number;
      // Hovering an option must not scroll the list under the pointer
      shouldScrollToActive: boolean;
    };

// Leaves room for the navigation and the input on low screens. Otherwise
// scrolling to an option pushes the input behind the navigation.
const MENU_HEIGHT_CLASS = "max-h-[clamp(6rem,calc(100dvh-11rem),16rem)]";

interface ComboboxProps<Option extends SearchableOption> {
  value: string | undefined;
  options: Option[];
  onChange: (value: string) => void;
  // Text shown while nothing is typed, usually the label of the current value
  displayText: string;
  inputID?: string;
  ariaLabel: string;
  className?: string;
  triggerClassName: string;
  inputClassName?: string;
  menuClassName?: string;
  optionClassName: string;
  chevronClassName?: string;
  icon?: React.ReactNode;
  renderOption?: (option: Option) => React.ReactNode;
}

// A select that filters its options while typing. The input stays empty until
// the user types and shows the current value as its placeholder, so typing
// always starts a new search.
export default function Combobox<Option extends SearchableOption>({
  value,
  options,
  onChange,
  displayText,
  inputID,
  ariaLabel,
  className = "",
  triggerClassName,
  inputClassName = "",
  menuClassName = "",
  optionClassName,
  chevronClassName = "w-5 h-5",
  icon,
  renderOption = getOptionLabel,
}: ComboboxProps<Option>) {
  const [state, setState] = useState<ComboboxState>({ type: "closed" });
  const inputRef = useRef<HTMLInputElement>(null);
  // The active option. Without one, the first option or the "No results" message
  const scrollTargetRef = useRef<HTMLDivElement>(null);
  const listID = useId();
  const currentValueID = useId();

  const isOpen = state.type === "open";
  const query = isOpen ? state.query : "";
  const visibleOptions = filterOptions(options, query);
  const activeIndex = isOpen ? state.activeIndex : -1;
  const activeOption = visibleOptions[activeIndex];
  const shouldScrollToActive = isOpen && state.shouldScrollToActive;

  useEffect(() => {
    if (!shouldScrollToActive) return;
    scrollTargetRef.current?.scrollIntoView({ block: "nearest" });
  }, [shouldScrollToActive, activeIndex, query]);

  function close() {
    setState({ type: "closed" });
  }

  function openWithQuery(nextQuery: string) {
    const matches = filterOptions(options, nextQuery);
    const selectedIndex = matches.findIndex((option) => option.value === value);
    const firstEnabledIndex = matches.findIndex((option) => !option.disabled);

    setState({
      type: "open",
      query: nextQuery,
      activeIndex:
        !nextQuery.trim() && selectedIndex !== -1
          ? selectedIndex
          : firstEnabledIndex,
      shouldScrollToActive: true,
    });
  }

  function setActiveIndex(nextIndex: number, shouldScroll: boolean) {
    setState({
      type: "open",
      query,
      activeIndex: nextIndex,
      shouldScrollToActive: shouldScroll,
    });
  }

  function moveActiveOption(direction: 1 | -1) {
    const enabledIndexes = visibleOptions.flatMap((option, index) =>
      option.disabled ? [] : [index]
    );
    if (enabledIndexes.length === 0) return;

    const nextIndex =
      direction === 1
        ? enabledIndexes.find((index) => index > activeIndex) ??
          enabledIndexes[0]
        : enabledIndexes.findLast((index) => index < activeIndex) ??
          enabledIndexes[enabledIndexes.length - 1];
    setActiveIndex(nextIndex, true);
  }

  function selectOption(option: Option | undefined) {
    if (!option || option.disabled) return;
    onChange(option.value);
    close();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    // The key belongs to the input method editor, e.g. to confirm a character
    if (event.nativeEvent.isComposing) return;

    if (!isOpen) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        openWithQuery("");
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveActiveOption(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        moveActiveOption(-1);
        break;
      case "Enter":
        event.preventDefault();
        selectOption(activeOption);
        break;
      case "Escape":
        event.preventDefault();
        close();
        break;
    }
  }

  function handleTriggerMouseDown(event: React.MouseEvent) {
    // Clicking next to the input must not blur it, as that closes the list
    if (event.target !== inputRef.current) event.preventDefault();
  }

  function handleTriggerClick(event: React.MouseEvent) {
    inputRef.current?.focus();
    if (!isOpen) {
      openWithQuery("");
      return;
    }

    // Clicking into the typed text only moves the cursor
    if (query && event.target === inputRef.current) return;
    close();
  }

  return (
    <div className={`relative ${className}`}>
      <div
        className={`flex items-center cursor-pointer focus-within:ring-2 focus-within:ring-foreground ${triggerClassName}`}
        onMouseDown={handleTriggerMouseDown}
        onClick={handleTriggerClick}
      >
        {icon}
        <input
          ref={inputRef}
          id={inputID}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-describedby={currentValueID}
          aria-expanded={isOpen}
          aria-controls={isOpen ? listID : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            activeOption ? `${listID}-${activeIndex}` : undefined
          }
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          placeholder={displayText}
          onChange={(event) => openWithQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={close}
          className={`flex-1 w-full min-w-0 bg-transparent cursor-pointer text-ellipsis text-foreground focus:outline-none placeholder:text-foreground ${
            isOpen ? "placeholder:opacity-50" : "placeholder:opacity-100"
          } ${inputClassName}`}
        />
        {/* The input is empty, so screen readers get the current value from here */}
        <span id={currentValueID} hidden>
          {displayText}
        </span>
        <svg
          aria-hidden="true"
          className={`shrink-0 text-foreground transition-transform ${chevronClassName} ${
            isOpen ? "rotate-180" : ""
          }`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </div>

      {isOpen && (
        <div
          // Browsers make scrollable elements a tab stop, which would catch Tab
          tabIndex={-1}
          // Keeps the focus in the input while clicking or scrolling the list
          onMouseDown={(event) => event.preventDefault()}
          className={`absolute top-full left-0 bg-background dark:bg-muted rounded-default shadow-hover z-50 ${MENU_HEIGHT_CLASS} overflow-y-auto border border-muted dark:border-foreground/15 ${menuClassName}`}
        >
          <div id={listID} role="listbox" aria-label={ariaLabel}>
            {visibleOptions.map((option, index) => (
              <div
                key={option.value}
                ref={index === Math.max(activeIndex, 0) ? scrollTargetRef : undefined}
                id={`${listID}-${index}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled}
                onClick={() => selectOption(option)}
                onMouseMove={() => {
                  if (option.disabled || index === activeIndex) return;
                  setActiveIndex(index, false);
                }}
                className={`flex items-center text-foreground text-pretty ${optionClassName} ${
                  option.disabled
                    ? "opacity-40 cursor-not-allowed"
                    : "cursor-pointer"
                } ${
                  index === activeIndex
                    ? "bg-muted dark:bg-interactive-hover shadow-[inset_3px_0_0_var(--primary)]"
                    : ""
                } ${option.value === value ? "font-semibold" : ""}`}
              >
                {renderOption(option)}
              </div>
            ))}
          </div>
          {visibleOptions.length === 0 && (
            <div
              ref={scrollTargetRef}
              role="status"
              className={`text-foreground/60 text-pretty ${optionClassName}`}
            >
              No results
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface SearchableOption {
  value: string;
  label?: string;
  disabled?: boolean;
}

export function getOptionLabel(option: SearchableOption): string {
  return option.label || option.value;
}

// Keeps the options that have a word starting with the query. Options that
// start with it themselves come first: "s" lists "Spanish" before "Fire Ship".
export function filterOptions<Option extends SearchableOption>(
  options: Option[],
  query: string
): Option[] {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return options;

  // An empty value is a placeholder like "Select unit...", not a search result
  const searchableOptions = options.filter((option) => option.value !== "");
  const startsWithQuery = searchableOptions.filter((option) =>
    normalizeText(getOptionLabel(option)).startsWith(normalizedQuery)
  );
  const hasWordWithQuery = searchableOptions.filter(
    (option) =>
      !startsWithQuery.includes(option) &&
      hasWordStartingWith(normalizeText(getOptionLabel(option)), normalizedQuery)
  );

  return [...startsWithQuery, ...hasWordWithQuery];
}

function hasWordStartingWith(text: string, query: string): boolean {
  return Array.from(text.matchAll(/[\p{L}\p{N}]+/gu)).some((word) =>
    text.startsWith(query, word.index)
  );
}

// Ignores case and accents
function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

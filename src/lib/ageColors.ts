// Sets the color that `bg-age` uses. Titles without an age keep the muted default.
const AGE_COLOR_CLASSES: Record<string, string> = {
  "Dark Age": "age-dark",
  "Feudal Age": "age-feudal",
  "Castle Age": "age-castle",
  "Imperial Age": "age-imperial",
  "Advance to Feudal Age": "age-transition",
  "Advance to Castle Age": "age-transition",
  "Advance to Imperial Age": "age-transition",
};

export function getAgeColorClass(ageTitle: string): string {
  return AGE_COLOR_CLASSES[ageTitle] ?? "";
}

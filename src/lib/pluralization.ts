/**
 * Pluralization utility for Age of Empires II unit and building names
 */

const IRREGULAR_PLURALS: Record<string, string> = {
  "Man-at-Arms": "Men-at-Arms",
  Barracks: "Barracks",
  Leitis: "Leitis",
};

/**
 * Pluralize a unit or building name
 */
export function pluralize(name: string, count: number = 2): string {
  if (count === 1) {
    return name;
  }

  // Check for irregular plurals first
  if (name in IRREGULAR_PLURALS) {
    return IRREGULAR_PLURALS[name];
  }

  // Collective names stay the same, e.g. "Light Cavalry" or "Flemish Militia"
  if (/(Cavalry|Militia)$/.test(name)) {
    return name;
  }

  // Units ending in -man, e.g. "Crossbowman" or "Long Swordsman"
  if (/man$/.test(name)) {
    return name.replace(/man$/, "men");
  }

  // Words ending in 's', 'x', 'z', 'ch', 'sh' typically add 'es'
  if (/[sxz]$|[cs]h$/.test(name)) {
    return `${name}es`;
  }

  // Words ending in consonant + 'y' change to 'ies'
  if (/[^aeiou]y$/i.test(name)) {
    return name.slice(0, -1) + "ies";
  }

  // Default: add 's'
  return `${name}s`;
}

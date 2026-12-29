/**
 * Pluralization utility for Age of Empires II unit and building names
 */

const IRREGULAR_PLURALS: Record<string, string> = {
  "Man-at-Arms": "Men-at-Arms",
  Barracks: "Barracks",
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

  // Only the noun changes in names like "Konnik (Dismounted)"
  const qualifiedName = name.match(/^(.+) (\(.+\))$/);
  if (qualifiedName) {
    return `${pluralize(qualifiedName[1], count)} ${qualifiedName[2]}`;
  }

  // Some names stay the same, e.g. "Light Cavalry", "Flemish Militia" or "Elite Leitis"
  if (/(Cavalry|Militia|Leitis)$/.test(name)) {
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

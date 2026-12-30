import gameRules from "@/data/gameRules.json";

/**
 * What a building, unit or technology needs, taken from the game files of
 * Update 188329 (October 2026).
 */
export interface GameRule {
  age: string;
  civAges?: Record<string, string>; // Civs that get it in another age
  civs?: string[]; // The only civs that have it
  notCivs?: string[]; // Civs that don't have it
  buildings?: string[]; // One of these is needed
  noBuildingsNeededBy?: string[]; // Civs that can skip these buildings
  civBuildings?: Record<string, string[]>; // Buildings that also work for these civs
  buildingTechs?: Record<string, string>; // Buildings that only work with a technology
  requiredTech?: string;
  freeFor?: string[]; // Civs that don't have to research it
}

type GameRules = Record<string, GameRule>;

const BUILDING_RULES: GameRules = gameRules.buildings;
const UNIT_RULES: GameRules = gameRules.units;
// Some older builds use a different capitalization, e.g. "TwoManSaw"
const TECH_RULES: GameRules = Object.fromEntries(
  Object.entries(gameRules.technologies).map(([tech, rule]) => [
    tech.toLowerCase(),
    rule,
  ])
);

// Older builds use these names, the game has other technologies for them now
const RENAMED_TECHS: Record<string, string> = {
  wargalley: "warships",
  techwarhulk: "warships",
  galleon: "heavywarships",
  fastfireship: "heavywarships",
  wingedhussar: "techwingedhussar",
};

const SOUTH_AMERICAN_CIVS = ["Inca", "Mapuche", "Muisca", "Tupi"];

// Builds for a group of civs can use what any of these civs has
const CIV_GROUPS: Record<string, string[]> = {
  Meso: ["Aztecs", "Inca", "Maya"],
  "South American": SOUTH_AMERICAN_CIVS,
};

const DROP_OFF_BUILDINGS = ["mill", "lumberCamp", "miningCamp"];

export function getBuildingRule(building: string): GameRule | undefined {
  return BUILDING_RULES[building];
}

export function getUnitRule(unit: string): GameRule | undefined {
  return UNIT_RULES[unit];
}

export function getTechRule(tech: string): GameRule | undefined {
  return TECH_RULES[getCurrentTech(tech)];
}

/** False for technologies that were renamed or removed from the game. */
export function isCurrentTech(tech: string): boolean {
  return tech.toLowerCase() in TECH_RULES;
}

/** The lowercase name of the technology in the current game. */
export function getCurrentTech(tech: string): string {
  const name = tech.toLowerCase();
  return RENAMED_TECHS[name] ?? name;
}

export function isCivGroup(civilization = ""): boolean {
  return !civilization || civilization === "Generic" || civilization in CIV_GROUPS;
}

export function isAvailable(
  rule: GameRule | undefined,
  civilization = ""
): boolean {
  if (!rule || !civilization || civilization === "Generic") return true;

  return (CIV_GROUPS[civilization] ?? [civilization]).some(
    (civ) =>
      (!rule.civs || rule.civs.includes(civ)) && !rule.notCivs?.includes(civ)
  );
}

export function getRequiredAge(rule: GameRule, civilization = ""): string {
  return rule.civAges?.[civilization] ?? rule.age;
}

/** One of these buildings is needed, an empty list means none. */
export function getRequiredBuildings(
  rule: GameRule,
  civilization = ""
): string[] {
  if (rule.noBuildingsNeededBy?.includes(civilization)) return [];

  const buildings = (rule.buildings ?? []).filter((building) =>
    isAvailable(getBuildingRule(building), civilization)
  );
  return [...buildings, ...(rule.civBuildings?.[civilization] ?? [])];
}

/** The South American civs have one drop-off building for every resource. */
export function getBuildingsReplacedBy(
  building: string,
  civilization = ""
): string[] {
  const isSharedDropOff =
    DROP_OFF_BUILDINGS.includes(building) &&
    (civilization === "South American" ||
      SOUTH_AMERICAN_CIVS.includes(civilization));

  return isSharedDropOff ? DROP_OFF_BUILDINGS : [building];
}

export function isFreeTech(tech: string, civilization = ""): boolean {
  return getTechRule(tech)?.freeFor?.includes(civilization) ?? false;
}

/** The technology that has to be researched first, unless it is free. */
export function getRequiredTech(
  rule: GameRule | undefined,
  civilization?: string
): string | undefined {
  const requiredTech = rule?.requiredTech;
  if (!requiredTech || isFreeTech(requiredTech, civilization)) return undefined;
  return requiredTech;
}

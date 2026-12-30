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
  isRegional?: boolean; // Only a few related civs have it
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

// Builds for a group of civs can use what any of these civs has
export const CIV_GROUPS: Record<string, string[]> = {
  Meso: ["Aztecs", "Maya"],
  "South American": ["Inca", "Mapuche", "Muisca", "Tupi"],
};

const AGES = ["darkAge", "feudalAge", "castleAge", "imperialAge"];

// Advancing needs two of these. Variants of the same building only count once.
const AGE_UP_BUILDINGS: Record<string, string[][]> = {
  feudalAge: [
    ["mill", "folwark"],
    ["lumberCamp"],
    ["miningCamp"],
    ["muleCart"],
    ["dock", "harbor"],
    ["barracks"],
  ],
  castleAge: [
    ["archeryRange"],
    ["stable"],
    ["blacksmith"],
    ["market"],
    ["siegeWorkshop"], // Only Cumans can build it in time
  ],
  imperialAge: [
    ["siegeWorkshop"],
    ["monastery", "fortifiedChurch"],
    ["university"],
  ],
};

// One of these is enough to advance
const SINGLE_AGE_UP_BUILDINGS: Record<string, string[]> = {
  feudalAge: ["settlement"],
  imperialAge: ["castle", "krepost"],
};

const NO_AGE_UP_BUILDINGS_CIV = "Khmer";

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

function isCivGroup(civilization = ""): boolean {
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

function canBuild(building: string, civilization: string): boolean {
  const rule = getBuildingRule(building);
  return (
    !!rule &&
    isAvailable(rule, civilization) &&
    getCivsToSwitchTo(rule, civilization).length === 0
  );
}

/** One of these buildings is needed, an empty list means none. */
export function getRequiredBuildings(
  rule: GameRule,
  civilization = ""
): string[] {
  if (rule.noBuildingsNeededBy?.includes(civilization)) return [];

  const buildings = (rule.buildings ?? []).filter((building) =>
    canBuild(building, civilization)
  );
  return [...buildings, ...(rule.civBuildings?.[civilization] ?? [])];
}

export function isAgeBefore(age: string, otherAge: string): boolean {
  return AGES.indexOf(age) < AGES.indexOf(otherAge);
}

export function hasAgeUpBuildings(
  age: string,
  buildings: string[],
  civilization = ""
): boolean {
  const options = AGE_UP_BUILDINGS[age];
  if (!options || civilization === NO_AGE_UP_BUILDINGS_CIV) return true;

  const hasSingleBuilding = SINGLE_AGE_UP_BUILDINGS[age]?.some((building) =>
    buildings.includes(building)
  );
  const builtOptions = options.filter((variants) =>
    variants.some((building) => buildings.includes(building))
  );
  return hasSingleBuilding || builtOptions.length >= 2;
}

/** What to build before advancing: one of `single` or two of `pair`. */
export function getAgeUpBuildings(
  age: string,
  civilization = ""
): { single: string[]; pair: string[] } {
  const canBuildInTime = (building: string) => {
    const rule = getBuildingRule(building);
    return (
      !!rule &&
      canBuild(building, civilization) &&
      isAgeBefore(getRequiredAge(rule, civilization), age)
    );
  };

  return {
    single: (SINGLE_AGE_UP_BUILDINGS[age] ?? []).filter(canBuildInTime),
    pair: (AGE_UP_BUILDINGS[age] ?? []).flat().filter(canBuildInTime),
  };
}

/**
 * The civs to choose from when the build has no specific civ, but the rule needs
 * one. Groups of civs can use what is regional, but not what only one civ has.
 */
export function getCivsToSwitchTo(
  rule: GameRule,
  civilization = ""
): string[] {
  if (!rule.civs || !isCivGroup(civilization)) return [];

  const isUnique = rule.civs.length === 1;
  const isRegionalInGeneric = rule.isRegional && !(civilization in CIV_GROUPS);
  return isUnique || isRegionalInGeneric ? rule.civs : [];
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

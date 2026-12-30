import {
  IndexedBuildStep,
  splitIntoAlternativePaths,
  validateBuildOrder,
} from "@/lib/buildValidation";
import {
  getAgeLabel,
  getBuildingLabel,
  getTechnologyLabel,
  getUnitLabel,
} from "@/lib/gameConstants";
import {
  GameRule,
  getBuildingRule,
  getBuildingsReplacedBy,
  getCurrentTech,
  getRequiredAge,
  getRequiredBuildings,
  getRequiredTech,
  getTechRule,
  getUnitRule,
  isAvailable,
  isCivGroup,
  isFreeTech,
} from "@/lib/gameRules";
import { isFarm } from "@/lib/stepCounts";
import { Building, BuildOrderStep } from "@/types/buildFormat";

const AGES = ["darkAge", "feudalAge", "castleAge", "imperialAge"];

// Villagers need a place to drop off resources, so builds rarely list these
const DROP_OFF_BUILDINGS: Record<string, string[]> = {
  wood: ["lumberCamp", "muleCart"],
  gold: ["miningCamp", "muleCart"],
  stone: ["miningCamp", "muleCart"],
  berries: ["mill", "folwark"],
};

export interface StepProblem {
  stepIndex: number;
  problem: string;
}

/** Something a step adds. Custom steps are only text and never add anything. */
interface StepItem {
  type: "building" | "dropOffBuilding" | "unit" | "tech" | "age";
  value: string;
}

/** What the player has at a certain step. */
interface Progress {
  age: string;
  buildings: string[];
  techs: string[];
}

/** Everything that has to be fixed before a build can be published. */
export function getPublishErrors(
  steps: BuildOrderStep[],
  civilization: string | undefined
): string[] {
  if (steps.length === 0) return ["Add at least one step."];

  return [
    ...validateBuildOrder(steps).errors.map(({ message }) => message),
    ...steps.flatMap((step, index) => {
      const error = getIncompleteStepError(step);
      return error ? [`Step ${index + 1}: ${error}`] : [];
    }),
    ...validateStepRequirements(steps, civilization).map(
      ({ stepIndex, problem }) => `Step ${stepIndex + 1}: ${problem}`
    ),
  ];
}

/**
 * Checks for each step that the civilization can do it at that point: it has the
 * unit, building or technology, the right age and everything that is needed first.
 */
export function validateStepRequirements(
  steps: BuildOrderStep[],
  civilization: string | undefined
): StepProblem[] {
  // Alternative paths share their first steps, so these are only listed once
  const problems = new Map<string, StepProblem>();

  for (const path of splitIntoAlternativePaths(steps)) {
    for (const stepProblem of findProblems(path, civilization)) {
      const { stepIndex, problem } = stepProblem;
      problems.set(`${stepIndex}|${problem}`, stepProblem);
    }
  }

  return [...problems.values()];
}

function findProblems(
  path: IndexedBuildStep[],
  civilization: string | undefined
): StepProblem[] {
  const problems: StepProblem[] = [];
  let progress = createProgress(civilization);
  // Optional steps may be skipped, so only other optional steps can rely on them
  let progressWithOptional = progress;

  for (const { step, index } of path) {
    for (const item of getStepItems(step, path, civilization)) {
      const problem = getItemProblem(
        item,
        step.optional ? progressWithOptional : progress,
        civilization
      );
      if (problem) problems.push({ stepIndex: index, problem });

      progressWithOptional = addItem(progressWithOptional, item, civilization);
      if (!step.optional) progress = addItem(progress, item, civilization);
    }
  }

  return problems;
}

function createProgress(civilization: string | undefined): Progress {
  return {
    age: "darkAge",
    buildings:
      civilization === "Georgians"
        ? ["townCenter", "muleCart"]
        : ["townCenter"],
    techs: [],
  };
}

/** In the order in which they are built, trained or researched. */
function getStepItems(
  step: BuildOrderStep,
  path: IndexedBuildStep[],
  civilization: string | undefined
): StepItem[] {
  switch (step.type) {
    case "newVillagers":
      return getVillagerItems(step.task, step.buildings, civilization);
    case "moveVillagers":
      return getVillagerItems(step.to, step.buildings, civilization);
    case "build":
      return createItems("building", step.buildings?.map(({ type }) => type));
    case "collectGold":
      return createItems("dropOffBuilding", DROP_OFF_BUILDINGS.gold);
    case "research":
      return createItems("tech", step.tech);
    case "trainUnit":
      return createItems("unit", [step.unit]);
    case "newAge":
      return createItems("age", [step.age]);
    case "ageUp": {
      // Some builds end with advancing and never list the arrival
      const isArrivalListed = path.some(
        (entry) => entry.step.type === "newAge" && entry.step.age === step.age
      );
      return isArrivalListed ? [] : createItems("age", [step.age]);
    }
    default:
      return [];
  }
}

function getVillagerItems(
  task: string,
  buildings: Building[] | undefined,
  civilization: string | undefined
): StepItem[] {
  // Khitans have pastures instead of farms
  const seedsFarms =
    isFarm(task) && isAvailable(getBuildingRule("farm"), civilization);

  return [
    ...createItems("dropOffBuilding", DROP_OFF_BUILDINGS[task]),
    ...createItems("building", buildings?.map(({ type }) => type)),
    ...createItems("building", seedsFarms ? ["farm"] : []),
  ];
}

/** Leaves out what the author has not selected yet. */
function createItems(
  type: StepItem["type"],
  values: string[] = []
): StepItem[] {
  return values.filter(Boolean).map((value) => ({ type, value }));
}

function addItem(
  progress: Progress,
  { type, value }: StepItem,
  civilization: string | undefined
): Progress {
  switch (type) {
    case "building":
    case "dropOffBuilding":
      return {
        ...progress,
        buildings: [
          ...progress.buildings,
          ...getBuildingsReplacedBy(value, civilization),
        ],
      };
    case "tech":
      return { ...progress, techs: [...progress.techs, value] };
    case "age":
      return { ...progress, age: value };
    default:
      return progress;
  }
}

function getItemProblem(
  { type, value }: StepItem,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  switch (type) {
    case "building":
      // On maps like Nomad, the first Town Center has to be built as well
      if (value === "townCenter" && progress.age === "darkAge") return undefined;

      return getRuleProblem(
        getBuildingLabel(value),
        getBuildingRule(value),
        progress,
        civilization
      );
    case "unit":
      return getRuleProblem(
        getUnitLabel(value),
        getUnitRule(value),
        progress,
        civilization
      );
    case "tech":
      return getTechProblem(value, progress, civilization);
    default:
      return undefined;
  }
}

function getTechProblem(
  tech: string,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  const label = getTechnologyLabel(tech);
  const rule = getTechRule(tech);

  if (!rule) return `${label} is not a technology that can be researched.`;
  if (isFreeTech(tech, civilization)) {
    return `${civilization} get ${label} for free, so it doesn't have to be researched.`;
  }

  return getRuleProblem(label, rule, progress, civilization);
}

function getRuleProblem(
  label: string,
  rule: GameRule | undefined,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  if (!rule) return undefined;

  if (!isAvailable(rule, civilization)) {
    return `${label} is not available for ${civilization}.`;
  }

  const requiredAge = getRequiredAge(rule, civilization);
  if (AGES.indexOf(progress.age) < AGES.indexOf(requiredAge)) {
    return `${label} requires ${getAgeLabel(requiredAge)}, which is not reached yet.`;
  }

  const buildings = getRequiredBuildings(rule, civilization).filter(
    (building) => {
      const buildingTech = rule.buildingTechs?.[building];
      return !buildingTech || hasTech(buildingTech, progress);
    }
  );
  const hasRequiredBuilding =
    buildings.length === 0 ||
    buildings.some((building) => progress.buildings.includes(building));
  if (!hasRequiredBuilding) {
    // A group of civs has all variants, the first one is the common one
    const labels = buildings
      .slice(0, isCivGroup(civilization) ? 1 : undefined)
      .map(getBuildingLabel);
    return `${label} requires ${labels.join(" or ")}. Build it first.`;
  }

  const requiredTech = getRequiredTech(rule, civilization);
  if (requiredTech && !hasTech(requiredTech, progress)) {
    const techLabel = getTechnologyLabel(requiredTech);
    // Upgraded units and buildings share their name with the technology
    return techLabel === label
      ? `${label} has to be researched first.`
      : `${label} requires ${techLabel}. Research it first.`;
  }

  return undefined;
}

function hasTech(tech: string, progress: Progress): boolean {
  return progress.techs.some(
    (item) => getCurrentTech(item) === getCurrentTech(tech)
  );
}

/** While editing, a step may still be incomplete. */
function getIncompleteStepError(step: BuildOrderStep): string | undefined {
  switch (step.type) {
    case "research":
      return step.tech?.length && step.tech.every(Boolean)
        ? undefined
        : "Select a technology.";
    case "trainUnit":
      return step.unit ? undefined : "Select a unit.";
    case "build":
      return step.buildings?.length ? undefined : "Select a building.";
    default:
      return undefined;
  }
}

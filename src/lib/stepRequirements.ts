import {
  formatStepProblem,
  IndexedBuildStep,
  StepProblem,
  splitIntoAlternativePaths,
  validateBuildOrder,
} from "@/lib/buildValidation";
import { getCollectGoldTaskMetadata } from "@/lib/collectGoldTasks";
import {
  getAgeLabel,
  getBuildingLabel,
  getTechnologyLabel,
  getUnitLabel,
} from "@/lib/gameConstants";
import {
  GameRule,
  getAgeUpBuildings,
  getBuildingRule,
  getCivsToSwitchTo,
  getCurrentTech,
  getRequiredAge,
  getRequiredBuildings,
  getRequiredTech,
  getTechRule,
  getUnitRule,
  hasAgeUpBuildings,
  isAgeBefore,
  isAvailable,
  isFreeTech,
} from "@/lib/gameRules";
import { isFarm } from "@/lib/stepCounts";
import { normalizeTaskIdentifier } from "@/lib/taskUtils";
import { Building, BuildOrderStep } from "@/types/buildFormat";

// Villagers need a place to drop off resources, so builds rarely list these
const DROP_OFF_BUILDINGS: Record<string, string[]> = {
  wood: ["lumberCamp", "muleCart", "settlement"],
  gold: ["miningCamp", "muleCart", "settlement"],
  stone: ["miningCamp", "muleCart", "settlement"],
  berries: ["mill", "folwark", "settlement"],
};

const MAX_LISTED_CIVS = 6;

/** Something a step adds or needs. Custom steps are only text and have none. */
interface StepItem {
  type:
    | "building"
    | "dropOffBuilding"
    | "requiredBuilding"
    | "unit"
    | "tech"
    | "ageUp"
    | "age";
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

  return getStepProblems(steps, civilization).map(formatStepProblem);
}

/** Everything that is wrong with the steps, in the order of the steps. */
export function getStepProblems(
  steps: BuildOrderStep[],
  civilization: string | undefined
): StepProblem[] {
  const incompleteSteps = steps.flatMap((step, stepIndex) => {
    const problem = getIncompleteStepProblem(step);
    return problem ? [{ stepIndex, problem }] : [];
  });

  return [
    ...validateBuildOrder(steps),
    ...incompleteSteps,
    ...validateStepRequirements(steps, civilization),
  ].sort((first, second) => first.stepIndex - second.stepIndex);
}

/** All later steps depend on the age, and a decision only names a path. */
export function canBeOptional({ type }: BuildOrderStep): boolean {
  return type !== "ageUp" && type !== "newAge" && type !== "decision";
}

/**
 * Checks for each step that the civilization can do it at that point: it has the
 * unit, building or technology, the right age and everything that is needed first.
 */
function validateStepRequirements(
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
    const isOptional = step.optional && canBeOptional(step);
    if (step.optional && !isOptional) {
      problems.push({
        stepIndex: index,
        problem: "Advancing to an age can't be optional. Make this step required.",
      });
    }

    for (const item of getStepItems(step, path, civilization)) {
      const problem = getItemProblem(
        item,
        isOptional ? progressWithOptional : progress,
        civilization
      );
      if (problem) problems.push({ stepIndex: index, problem });

      progressWithOptional = addItem(progressWithOptional, item);
      if (!isOptional) progress = addItem(progress, item);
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
      return getCollectGoldItems(step.task, civilization);
    case "trade":
      return createItems("requiredBuilding", ["market"]);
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
      return [
        ...createItems("ageUp", [step.age]),
        ...createItems("age", isArrivalListed ? [] : [step.age]),
      ];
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
    ...getDropOffItems(task, civilization, buildings),
    ...createItems("building", buildings?.map(({ type }) => type)),
    ...createItems("building", seedsFarms ? ["farm"] : []),
  ];
}

function getCollectGoldItems(
  task: string,
  civilization: string | undefined
): StepItem[] {
  const metadata = getCollectGoldTaskMetadata(task);
  if (!metadata) return [];

  return [
    ...createItems(
      "requiredBuilding",
      metadata.subType === "moveVillagers" ? [metadata.requiredBuilding] : []
    ),
    ...getDropOffItems("gold", civilization),
  ];
}

/** The one the step builds, otherwise the usual one of the civilization. */
function getDropOffItems(
  task: string,
  civilization: string | undefined,
  buildings: Building[] = []
): StepItem[] {
  // Some older builds use a different capitalization, e.g. "Wood"
  const types = DROP_OFF_BUILDINGS[normalizeTaskIdentifier(task)] ?? [];
  const dropOffBuilding =
    types.find((type) => buildings.some((building) => building.type === type)) ??
    types.find((type) => isAvailable(getBuildingRule(type), civilization));

  return createItems("dropOffBuilding", dropOffBuilding ? [dropOffBuilding] : []);
}

/** Leaves out what the author has not selected yet. */
function createItems(
  type: StepItem["type"],
  values: string[] = []
): StepItem[] {
  return values.filter(Boolean).map((value) => ({ type, value }));
}

function addItem(progress: Progress, { type, value }: StepItem): Progress {
  switch (type) {
    case "dropOffBuilding":
      // A Mule Cart built earlier also works, so no Lumber Camp is needed
      return hasDropOffBuilding(value, progress)
        ? progress
        : addItem(progress, { type: "building", value });
    case "building":
      return {
        ...progress,
        buildings: [...progress.buildings, value],
      };
    case "tech":
      return { ...progress, techs: [...progress.techs, value] };
    case "age":
      return isAgeBefore(progress.age, value)
        ? { ...progress, age: value }
        : progress;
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
        "build",
        getBuildingRule(value),
        progress,
        civilization
      );
    case "requiredBuilding":
      return progress.buildings.includes(value)
        ? undefined
        : `This step requires ${getBuildingLabel(value)}. Build it first.`;
    case "unit":
      return getUnitProblem(value, progress, civilization);
    case "tech":
      return getTechProblem(value, progress, civilization);
    case "ageUp":
      return getAgeUpProblem(value, progress, civilization);
    case "age":
      return isAgeBefore(progress.age, value)
        ? undefined
        : `${getAgeLabel(value)} is already reached.`;
    default:
      return undefined;
  }
}

function getAgeUpProblem(
  age: string,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  if (hasAgeUpBuildings(age, progress.buildings, civilization)) return undefined;

  const { single, pair } = getAgeUpBuildings(age, civilization);
  const singleText =
    single.length > 0 ? `${joinWithOr(single.map(getBuildingLabel))}, or ` : "";
  const pairText = pair.map(getBuildingLabel).join(", ");
  return `${getAgeLabel(age)} requires ${singleText}two different buildings from this list: ${pairText}. Build them first.`;
}

function getUnitProblem(
  unit: string,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  const label = getUnitLabel(unit);
  const rule = getUnitRule(unit);

  if (!rule) return `${label} is not a unit that can be trained.`;

  return getRuleProblem(label, "train", rule, progress, civilization);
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

  return getRuleProblem(label, "research", rule, progress, civilization);
}

function getRuleProblem(
  label: string,
  action: "build" | "train" | "research",
  rule: GameRule | undefined,
  progress: Progress,
  civilization: string | undefined
): string | undefined {
  if (!rule) return undefined;

  if (!isAvailable(rule, civilization)) {
    return `${label} is not available for ${civilization}.`;
  }

  const civsToSwitchTo = getCivsToSwitchTo(rule, civilization);
  if (civsToSwitchTo.length > 0) {
    return `Switch to ${formatCivs(civsToSwitchTo)} to ${action} ${label}.`;
  }

  const requiredAge = getRequiredAge(rule, civilization);
  if (isAgeBefore(progress.age, requiredAge)) {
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
    return `${label} requires ${joinWithOr(buildings.map(getBuildingLabel))}. Build it first.`;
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

/** Long lists are shortened to a few examples. */
function formatCivs(civs: string[]): string {
  return civs.length > MAX_LISTED_CIVS
    ? `a civilization like ${joinWithOr(civs.slice(0, 3))}`
    : joinWithOr(civs);
}

function joinWithOr(items: string[]): string {
  if (items.length <= 1) return items.join();
  return `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/** Also true for another building that works for the same resource. */
function hasDropOffBuilding(building: string, progress: Progress): boolean {
  return Object.values(DROP_OFF_BUILDINGS).some(
    (types) =>
      types.includes(building) &&
      types.some((type) => progress.buildings.includes(type))
  );
}

function hasTech(tech: string, progress: Progress): boolean {
  return progress.techs.some(
    (item) => getCurrentTech(item) === getCurrentTech(tech)
  );
}

/** The author still has to select something. */
function getIncompleteStepProblem(step: BuildOrderStep): string | undefined {
  switch (step.type) {
    case "research":
      return step.tech?.length && step.tech.every(Boolean)
        ? undefined
        : "Select a technology.";
    case "trainUnit":
      return step.unit ? undefined : "Select a unit.";
    case "build":
      return step.buildings?.length ? undefined : "Select a building.";
    case "collectGold":
      return getCollectGoldTaskMetadata(step.task)
        ? undefined
        : "Select a gold task.";
    default:
      return undefined;
  }
}

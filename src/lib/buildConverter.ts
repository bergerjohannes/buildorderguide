import { BuildOrderStep, Resources } from "@/types/buildFormat";
import {
  Checkpoint,
  VillagerDistribution,
  AlternativeCheckpointPath,
} from "@/types/build";
import {
  getAgeLabel,
  getBuildingLabel,
  getTechnologyLabel,
  getUnitLabel,
} from "@/lib/gameConstants";
import { getWallText } from "@/lib/buildingText";
import { getBuildingRule, isAvailable } from "@/lib/gameRules";
import { convertTaskToReadableText } from "@/lib/stepParser";
import { pluralize } from "@/lib/pluralization";
import { formatMoveTaskLabel } from "@/lib/stepDescriptions";
import { validateAndThrow } from "@/lib/buildValidation";
import { SINGLE_UNIT_ONLY_UNITS } from "@/lib/specialUnits";
import {
  addToSplitCount,
  countBuildingsInStep,
  countLeavingFarmers,
  createSplitCount,
  FarmChanges,
  FarmState,
  getFarmChanges,
  isFarm,
  SplitCount,
} from "@/lib/stepCounts";
import { taskToResource } from "@/lib/taskUtils";
import { addOptionalPrefix, toTitleCaseLabel } from "@/lib/text";
import { getUptimesByStep } from "@/lib/uptime";

type AgeType = "dark_age" | "feudal_age" | "castle_age" | "imperial_age";
type TransitionType =
  | "dark_age_to_feudal_age"
  | "feudal_age_to_castle_age"
  | "castle_age_to_imperial_age";
type CheckpointOption = AgeType | TransitionType;

type FoodSourceKey = "deer" | "fox" | "chicken" | "shorefish";

const STANDARD_OPENING_FOOD_VILLAGERS = 6;
// Some authors only write in a custom step that a mill is built
const MILL_PATTERN = /\b(mill|folwark)s?\b/i;

interface ListAction {
  type: "building" | "research" | "unit";
  stepIndex: number;
  optional?: boolean;
  name: string;
  count?: number; // Left out when the item is never counted, e.g. walls or technologies
  suffix?: string;
  isContinuous?: boolean;
  isWall?: boolean; // Is already an action, e.g. "Wall Up"
}

interface NoteAction {
  type: "note";
  stepIndex: number;
  optional?: boolean;
  content: string;
}

type ChronologicalAction = ListAction | NoteAction;

interface SplitNotes {
  required: string[];
  optional: string[];
}

interface FoodActionCounters {
  pushDeer: SplitCount;
  takeAssignments: Record<FoodSourceKey, SplitCount>;
}

const FOOD_SOURCE_LABELS: Record<
  FoodSourceKey,
  { singular: string; plural: string }
> = {
  deer: { singular: "Deer", plural: "Deer" },
  fox: { singular: "Fox", plural: "Foxes" },
  chicken: { singular: "Chicken", plural: "Chickens" },
  shorefish: { singular: "Shore Fish", plural: "Shore Fish" },
};

function createEmptyFoodActions(): FoodActionCounters {
  return {
    pushDeer: createSplitCount(),
    takeAssignments: {
      deer: createSplitCount(),
      fox: createSplitCount(),
      chicken: createSplitCount(),
      shorefish: createSplitCount(),
    },
  };
}

function normalizeFoodSource(value: unknown): FoodSourceKey | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.toLowerCase().replace(/[^a-z]/g, "");

  switch (normalized) {
    case "deer":
      return "deer";
    case "fox":
      return "fox";
    case "chicken":
      return "chicken";
    case "shorefish":
      return "shorefish";
    default:
      return null;
  }
}

function parseCount(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string") {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  return 0;
}

function extractPositiveCount(
  value: unknown,
  defaultValue = 0
): number {
  const parsed = parseCount(value);
  if (parsed > 0) {
    return parsed;
  }
  return defaultValue;
}

function formatPushSegment(count: number): string {
  const normalized = Math.max(1, Math.floor(count) || 1);
  return `Push ${normalized} Deer`;
}

function formatTakeSegment(
  source: FoodSourceKey,
  count: number
): string {
  const labels = FOOD_SOURCE_LABELS[source];
  const normalizedCount = Math.max(1, Math.floor(count) || 1);
  const villagerLabel = normalizedCount === 1 ? "Villager" : "Villagers";
  const resourceLabel =
    normalizedCount === 1 ? labels.singular : labels.plural;
  return `Take ${resourceLabel} with ${normalizedCount} ${villagerLabel}`;
}

function formatOpeningFoodNote(
  villagerCount: number,
  expectedCount: number = STANDARD_OPENING_FOOD_VILLAGERS
): string | undefined {
  if (villagerCount === 0) {
    return undefined;
  }
  if (villagerCount < expectedCount) {
    return toTitleCaseLabel(
      `Only ${villagerCount} ${pluralize("Villager", villagerCount)} on food initially`
    );
  }
  if (villagerCount > expectedCount) {
    return toTitleCaseLabel(`Put ${villagerCount} villagers on food initially`);
  }
  return undefined;
}

function createEmptyVillagerDistribution(): VillagerDistribution {
  return {
    food: 0,
    wood: 0,
    gold: 0,
    stone: 0,
    builders: 0,
    fishingShips: 0,
  };
}

function getTransitionType(targetAge: string): TransitionType {
  switch (targetAge) {
    case "castleAge":
      return "feudal_age_to_castle_age";
    case "imperialAge":
      return "castle_age_to_imperial_age";
    default:
      return "dark_age_to_feudal_age";
  }
}

function getAgeType(age: string): AgeType {
  switch (age) {
    case "castleAge":
      return "castle_age";
    case "imperialAge":
      return "imperial_age";
    default:
      return "feudal_age";
  }
}

function getVillagersFromResources(resources: Resources): VillagerDistribution {
  return {
    food: resources.food,
    wood: resources.wood,
    gold: resources.gold,
    stone: resources.stone,
    builders: resources.build,
    fishingShips: 0, // Don't track fishing ships separately yet
  };
}

function countVillagersSentToWood(step: BuildOrderStep): number {
  if (step.type === "newVillagers" && taskToResource(step.task) === "wood") {
    return Number(step.count) || 0;
  }
  if (step.type === "moveVillagers" && taskToResource(step.to) === "wood") {
    return Number(step.count) || 0;
  }
  return 0;
}

/** The building that works as a mill for the civilization. */
function getMillType(civilization: string): string {
  const millType = ["mill", "folwark", "settlement"].find((type) =>
    isAvailable(getBuildingRule(type), civilization)
  );
  return millType ?? "mill";
}

function countMillsInStep(step: BuildOrderStep, civilization: string): number {
  return countBuildingsInStep(step, getMillType(civilization));
}

function extractBuildingsFromStep(
  step: BuildOrderStep,
  civilization: string,
  stepIndex: number,
  firstMillStepIndex: number | null
): ChronologicalAction[] {
  const actions: ChronologicalAction[] = [];

  if (
    (step.type === "build" ||
      step.type === "newVillagers" ||
      step.type === "moveVillagers") &&
    step.buildings
  ) {
    step.buildings.forEach((building) => {
      // Skip houses as they're not strategically significant
      if (building.type === "house") return;

      // Skip farms (handled in food notes)
      if (building.type === "farm") return;

      // Skip mills, folwarks and settlements (handled in food notes)
      if (building.type === getMillType(civilization)) return;

      // Older South American builds have mills instead of settlements
      if (building.type === "mill" && civilization !== "Poles") return;

      // Skip lumber camps, mining camps, and mule carts in checkpoint notes
      if (
        building.type === "lumberCamp" ||
        building.type === "miningCamp" ||
        building.type === "muleCart"
      ) {
        return;
      }

      // Check if this is a wall type
      const wallText = getWallText(building.type);
      const isWallType =
        wallText !== undefined ||
        building.type === "fortifiedWall" ||
        building.type === "greatWall" ||
        building.type === "gate";

      const isBarracksBeforeMill =
        building.type === "barracks" &&
        firstMillStepIndex !== null &&
        stepIndex < firstMillStepIndex;

      actions.push({
        stepIndex,
        type: "building",
        name: wallText ?? formatBuildingName(building.type),
        isWall: wallText !== undefined,
        count: isWallType ? undefined : building.count || 1,
        suffix: isBarracksBeforeMill
          ? ` before ${getBuildingLabel(getMillType(civilization))}`
          : undefined,
        optional: step.optional,
      });
    });
  }

  return actions;
}

function extractResearchFromStep(step: BuildOrderStep, stepIndex: number): ChronologicalAction[] {
  const actions: ChronologicalAction[] = [];

  if (step.type === "research" && step.tech) {
    step.tech.forEach((tech) => {
      actions.push({
        stepIndex,
        type: "research",
        name: getTechnologyLabel(tech),
        optional: step.optional,
      });
    });
  }

  return actions;
}

function extractUnitsFromStep(step: BuildOrderStep, stepIndex: number): ChronologicalAction[] {
  const actions: ChronologicalAction[] = [];

  if (step.type === "trainUnit") {
    const isContinuous = step.count === "∞" || step.count === "unlimited";
    const isCounted = !isContinuous && !SINGLE_UNIT_ONLY_UNITS.has(step.unit);

    actions.push({
      stepIndex,
      type: "unit",
      name: getUnitLabel(step.unit),
      count: isCounted ? Number(step.count) : undefined,
      isContinuous,
      optional: step.optional,
    });
  }

  return actions;
}

function formatNewVillagers(task: string, villagers: string): string {
  return task.toLowerCase() === "boar"
    ? `Lure Boar with ${villagers}`
    : `Add ${villagers} to ${formatMoveTaskLabel(task, 2)}`;
}

function formatVillagerNote(
  step: Extract<BuildOrderStep, { type: "newVillagers" | "moveVillagers" }>
): string | undefined {
  const task = step.type === "newVillagers" ? step.task : step.to;
  const villagers = `${step.count} ${pluralize("Villager", step.count)}`;

  // The villager counts show forward villagers as builders
  if (task.toLowerCase() === "forward") {
    return `Send ${villagers} Forward`;
  }

  // The villager counts include optional steps, so those are listed as well.
  // Farms and animals already have their own note.
  if (!step.optional || isFarm(task) || normalizeFoodSource(task) !== null) {
    return undefined;
  }

  return step.type === "newVillagers"
    ? formatNewVillagers(task, villagers)
    : `Move ${villagers} from ${formatMoveTaskLabel(step.from, 2)} to ${formatMoveTaskLabel(task, 2)}`;
}

function extractNotesFromStep(step: BuildOrderStep, stepIndex: number): ChronologicalAction[] {
  const actions: ChronologicalAction[] = [];

  // Process collectGold type steps
  const unknownStep = step as unknown as Record<string, unknown>;
  if (unknownStep.type === "collectGold") {
    const description = convertTaskToReadableText(unknownStep.task as string);
    actions.push({
      stepIndex,
      type: 'note',
      content: description,
      optional: step.optional
    });
  }

  // Process custom type steps
  if (step.type === "custom") {
    const text = typeof step.text === "string" ? step.text.trim() : "";
    if (text) {
      actions.push({
        stepIndex,
        type: 'note',
        content: text,
        optional: step.optional
      });
    }
  }

  if (step.type === "newVillagers" || step.type === "moveVillagers") {
    const content = formatVillagerNote(step);
    if (content) {
      actions.push({
        stepIndex,
        type: "note",
        content,
        optional: step.optional,
      });
    }
  }

  // Process trade type steps
  if (step.type === "trade") {
    const actionText = step.action === "sell" ? "Sell" : "Buy";
    const resourceName = step.resource.charAt(0).toUpperCase() + step.resource.slice(1);
    const content = `${actionText} ${step.count} ${resourceName}`;
    actions.push({
      stepIndex,
      type: 'note',
      content,
      optional: step.optional
    });
  }

  return actions;
}

function formatBuildingName(buildingType: string): string {
  // Handle special cases and formatting
  const buildingMap: { [key: string]: string } = {
    archeryRange: "Range",
    barracks: "Barracks",
    stable: "Stable",
    siegeWorkshop: "Siege Workshop",
    blacksmith: "Blacksmith",
    market: "Market",
    monastery: "Monastery",
    university: "University",
    castle: "Castle",
    townCenter: "Town Center",
    mill: "Mill",
    lumberCamp: "Lumber Camp",
    miningCamp: "Mining Camp",
    dock: "Dock",
    house: "House",
    farm: "Farm",
    muleCart: "Mule Cart",
    folwark: "Folwark",
    fortifiedChurch: "Fortified Church",
    caravanserai: "Caravanserai",
    watchTower: "Watch Tower",
    guardTower: "Guard Tower",
    donjon: "Donjon",
    feitoria: "Feitoria",
    krepost: "Krepost",
    harbor: "Harbor",
    pasture: "Pasture",
    fortifiedWall: "Fortified Wall",
    greatWall: "Great Wall",
    gate: "Gate",
    tower: "Tower",
  };

  return buildingMap[buildingType] ?? getBuildingLabel(buildingType);
}

// Adds up repeated items, e.g. 2 Ranges and 1 Range become "3 Ranges"
function formatActionList(actions: ListAction[]): string {
  const mergedActions = new Map<string, ListAction>();

  for (const action of actions) {
    const key = `${action.name}${action.suffix ?? ""}`;
    const existing = mergedActions.get(key);

    if (!existing) {
      mergedActions.set(key, action);
    } else if (existing.count !== undefined && action.count !== undefined) {
      mergedActions.set(key, {
        ...existing,
        count: existing.count + action.count,
      });
    }
  }

  return Array.from(mergedActions.values())
    .map(({ name, count = 1, suffix = "" }) =>
      count > 1 ? `${count} ${pluralize(name, count)}${suffix}` : `${name}${suffix}`
    )
    .join(" + ");
}

function formatBuildingActions(actions: ListAction[]): string {
  const walls = actions.filter((action) => action.isWall);
  const buildings = actions.filter((action) => !action.isWall);
  if (buildings.length === 0) return formatActionList(walls);

  const buildingText = `Build ${formatActionList(buildings)}`;
  return walls.length > 0
    ? `${buildingText} + ${formatActionList(walls)}`
    : buildingText;
}

function formatUnits(actions: ListAction[]): string {
  // Units keep their order, so only neighbors of the same kind are listed together
  const groups: ListAction[][] = [];
  for (const action of actions) {
    const group = groups.at(-1);
    if (group && group[0].isContinuous === action.isContinuous) {
      group.push(action);
    } else {
      groups.push([action]);
    }
  }

  return groups
    .map((group) =>
      group[0].isContinuous
        ? `Start Training ${formatActionList(
            group.map((action) => ({ ...action, name: pluralize(action.name) }))
          )}`
        : `Train ${formatActionList(group)}`
    )
    .join(" | ");
}

function formatActions(actions: ChronologicalAction[]): string {
  const listActions = actions.filter((action) => action.type !== "note");

  switch (actions[0].type) {
    case "building":
      return formatBuildingActions(listActions);
    case "research":
      return `Research ${formatActionList(listActions)}`;
    case "unit":
      return formatUnits(listActions);
    case "note":
      return actions
        .filter((action) => action.type === "note")
        .map((action) => action.content)
        .join(" | ");
  }
}

function consolidateChronologicalActions(actions: ChronologicalAction[]): string[] {
  if (actions.length === 0) return [];

  // Sort by step index to maintain chronological order
  const sortedActions = [...actions].sort((a, b) => a.stepIndex - b.stepIndex);

  // Group consecutive actions of the same type and optional status for consolidation
  const groups: { type: string; optional: boolean; actions: ChronologicalAction[] }[] = [];
  let currentGroup: { type: string; optional: boolean; actions: ChronologicalAction[] } | null = null;

  sortedActions.forEach(action => {
    const isOptional = action.optional || false;
    if (!currentGroup || currentGroup.type !== action.type || currentGroup.optional !== isOptional) {
      currentGroup = { type: action.type, optional: isOptional, actions: [action] };
      groups.push(currentGroup);
    } else {
      currentGroup.actions.push(action);
    }
  });

  // Consolidate each group and maintain order
  return groups.map((group) => {
    const text = formatActions(group.actions);
    return group.optional ? addOptionalPrefix(text) : text;
  });
}

function villagersAreEqual(
  a: VillagerDistribution,
  b: VillagerDistribution
): boolean {
  return (
    a.food === b.food &&
    a.wood === b.wood &&
    a.gold === b.gold &&
    a.stone === b.stone &&
    a.builders === b.builders &&
    a.fishingShips === b.fishingShips
  );
}

function formatNewBuildings(
  action: "Build" | "Seed",
  name: string,
  built: number,
  previous: SplitCount
): string {
  if (previous.required === 0) {
    return action === "Build" && built === 1
      ? `Build ${name}`
      : `${action} ${built} ${pluralize(name, built)}`;
  }
  // The player may have skipped the optional ones, so the total isn't known
  if (previous.optional > 0) {
    return `${action} ${built} More ${pluralize(name, built)}`;
  }

  const total = previous.required + built;
  return `Go Up to ${total} ${pluralize(name, total)}`;
}

function formatCamps(
  name: string,
  built: SplitCount,
  previous: SplitCount,
  isDarkAge: boolean
): SplitNotes {
  // Nearly every build starts with one in the Dark Age, so that one isn't noted
  const isStandard =
    isDarkAge &&
    built.required === 1 &&
    previous.required === 0 &&
    previous.optional === 0;

  return {
    required:
      built.required > 0 && !isStandard
        ? [formatNewBuildings("Build", name, built.required, previous)]
        : [],
    optional:
      built.optional > 0
        ? [
            formatNewBuildings("Build", name, built.optional, {
              required: previous.required + built.required,
              optional: previous.optional,
            }),
          ]
        : [],
  };
}

// The optional part comes last, so it's clear that nothing after it is required
function joinNotes({ required, optional }: SplitNotes): string | undefined {
  const parts = [...required];
  if (optional.length > 0) {
    parts.push(`Optional: ${optional.join(" + ")}`);
  }
  return parts.length > 0 ? parts.join(" + ") : undefined;
}

function formatFarmChanges(
  { seeded, reused }: FarmChanges,
  previousFarms: SplitCount
): string[] {
  const parts: string[] = [];

  if (seeded > 0) {
    parts.push(formatNewBuildings("Seed", "Farm", seeded, previousFarms));
  }
  if (reused > 0) {
    parts.push(
      `Put ${reused} ${pluralize("Villager", reused)} on Existing ${pluralize("Farm", reused)}`
    );
  }

  return parts;
}

function formatFoodAction(
  { required, optional }: SplitCount,
  format: (count: number) => string
): SplitNotes {
  return {
    required: required > 0 ? [format(required)] : [],
    optional: optional > 0 ? [format(optional)] : [],
  };
}

function mergeNotes(notes: SplitNotes[]): SplitNotes {
  return {
    required: notes.flatMap((note) => note.required),
    optional: notes.flatMap((note) => note.optional),
  };
}

function getAnimalNotes({
  pushDeer,
  takeAssignments,
}: FoodActionCounters): { food: SplitNotes; gold: SplitNotes } {
  const formatTake = (source: FoodSourceKey) =>
    formatFoodAction(takeAssignments[source], (count) =>
      formatTakeSegment(source, count)
    );

  return {
    food: mergeNotes([
      formatFoodAction(pushDeer, formatPushSegment),
      // Pushed deer are taken under the Town Center, which needs no extra note
      ...(pushDeer.required > 0 ? [] : [formatTake("deer")]),
      formatTake("chicken"),
      formatTake("shorefish"),
    ]),
    gold: formatTake("fox"),
  };
}

function findFirstMillStepIndex(
  steps: BuildOrderStep[],
  civilization: string
): number | null {
  const index = steps.findIndex(
    (step) => countMillsInStep(step, civilization) > 0
  );
  return index === -1 ? null : index;
}

export function convertStepsToCheckpoints(
  steps: BuildOrderStep[],
  civilization: string
): Checkpoint[] {
  validateAndThrow(steps);
  return buildCheckpoints(steps, civilization).checkpoints;
}

/**
 * Converts the steps of one path into checkpoints. When the path belongs to a
 * branch, branchStartIndex is the index of the first step after the split. The
 * checkpoints are cut there, so the ones of the branch can be shown on their own.
 */
function buildCheckpoints(
  steps: BuildOrderStep[],
  civilization: string,
  options: {
    branchStartIndex?: number;
    continuesInBranches?: boolean;
    isMillBuiltInEveryBranch?: boolean;
  } = {}
): { checkpoints: Checkpoint[]; branchCheckpoints: Checkpoint[] } {
  const {
    branchStartIndex,
    continuesInBranches = false,
    isMillBuiltInEveryBranch = false,
  } = options;
  const firstMillStepIndex =
    findFirstMillStepIndex(steps, civilization) ??
    (isMillBuiltInEveryBranch ? steps.length : null);

  const checkpoints: Checkpoint[] = [];
  let checkpointCountAtBranchStart = 0;
  let currentCheckpointType: CheckpointOption = "dark_age";
  let currentUptime: number | undefined;
  let currentVillagers = createEmptyVillagerDistribution();
  const uptimesByStep = getUptimesByStep(steps, civilization);

  // Collected across the whole path
  const previousFarms = createSplitCount();
  const previousLumberCamps = createSplitCount();
  const previousMills = createSplitCount();
  let farms: FarmState = { total: 0, abandoned: 0 };
  let initialWoodVillagers: number | undefined;
  let isInitialWoodNoted = false;
  let openingFoodNote: string | undefined;
  let hasCapturedOpeningFood = false;
  let maxFoodBeforeNonFood = 0;
  let isMillMentioned = false;

  // Collected since the last checkpoint
  let actions: ChronologicalAction[] = [];
  let mills = createSplitCount();
  let lumberCamps = createSplitCount();
  let seededFarms = createSplitCount();
  let farmersOnReusedFarms = createSplitCount();
  let mostRequiredReusedFarms = 0;
  let mostReusedFarms = 0;
  let checkpointFoodActions = createEmptyFoodActions();

  const captureOpeningFoodNote = (step: BuildOrderStep) => {
    if (hasCapturedOpeningFood) {
      return;
    }

    const { food, wood, gold, stone, build } = step.resources;
    const hasNonFoodVillagers = wood > 0 || gold > 0 || stone > 0 || build > 0;

    if (!hasNonFoodVillagers) {
      maxFoodBeforeNonFood = Math.max(maxFoodBeforeNonFood, food);
      return;
    }

    openingFoodNote = formatOpeningFoodNote(maxFoodBeforeNonFood || food);
    hasCapturedOpeningFood = true;
  };

  const getWoodNote = (): string | undefined => {
    const isDarkAge = currentCheckpointType === "dark_age";
    const parts: string[] = [];
    if (
      isDarkAge &&
      initialWoodVillagers !== undefined &&
      !isInitialWoodNoted &&
      initialWoodVillagers !== currentVillagers.wood
    ) {
      parts.push(toTitleCaseLabel(`${initialWoodVillagers} initially`));
    }

    const lumberCampNote = joinNotes(
      formatCamps("Lumber Camp", lumberCamps, previousLumberCamps, isDarkAge)
    );
    if (lumberCampNote) {
      parts.push(lumberCampNote);
    }

    return parts.length > 0 ? parts.join("; ") : undefined;
  };

  const finishCheckpoint = ({ isPhaseFinished }: { isPhaseFinished: boolean }) => {
    const emptyVillagers = createEmptyVillagerDistribution();
    const hasStarted =
      actions.length > 0 || !villagersAreEqual(currentVillagers, emptyVillagers);
    const isDarkAge = currentCheckpointType === "dark_age";
    const millType = getMillType(civilization);
    const millName = getBuildingLabel(millType);
    const isMillSkipped =
      isPhaseFinished &&
      hasStarted &&
      isDarkAge &&
      millType !== "settlement" && // Needed for wood as well, so never skipped
      !isMillMentioned &&
      [mills, previousMills].every(
        ({ required, optional }) => required + optional === 0
      );
    const animalNotes = getAnimalNotes(checkpointFoodActions);

    const foodNote = joinNotes(
      mergeNotes([
        { required: openingFoodNote ? [openingFoodNote] : [], optional: [] },
        animalNotes.food,
        { required: isMillSkipped ? [`Skip ${millName}`] : [], optional: [] },
        formatCamps(millName, mills, previousMills, isDarkAge),
        {
          required: formatFarmChanges(
            { seeded: seededFarms.required, reused: mostRequiredReusedFarms },
            previousFarms
          ),
          optional: formatFarmChanges(
            {
              seeded: seededFarms.optional,
              reused: mostReusedFarms - mostRequiredReusedFarms,
            },
            {
              required: previousFarms.required + seededFarms.required,
              optional: previousFarms.optional,
            }
          ),
        },
      ])
    );
    const goldNote = joinNotes(animalNotes.gold);
    const woodNote = getWoodNote();

    const previousVillagers = checkpoints.at(-1)?.villagers ?? emptyVillagers;
    const hasContent =
      !villagersAreEqual(currentVillagers, previousVillagers) ||
      actions.length > 0 ||
      foodNote !== undefined ||
      goldNote !== undefined ||
      woodNote !== undefined;
    // Some builds click up right away, which must not hide the age they reached
    const isNewAgeReached =
      isPhaseFinished &&
      currentUptime !== undefined &&
      checkpoints.at(-1)?.type !== currentCheckpointType;

    if (hasContent || isNewAgeReached) {
      checkpoints.push({
        type: currentCheckpointType,
        villagers: {
          ...currentVillagers,
          ...(foodNote && { foodNote }),
          ...(goldNote && { goldNote }),
          ...(woodNote && { woodNote }),
        },
        genericNotes: consolidateChronologicalActions(actions),
        uptime: currentUptime,
      });
    }

    previousFarms.required += seededFarms.required;
    previousFarms.optional += seededFarms.optional;
    previousLumberCamps.required += lumberCamps.required;
    previousLumberCamps.optional += lumberCamps.optional;
    previousMills.required += mills.required;
    previousMills.optional += mills.optional;
    isInitialWoodNoted = initialWoodVillagers !== undefined;
    openingFoodNote = undefined;
    actions = [];
    mills = createSplitCount();
    lumberCamps = createSplitCount();
    seededFarms = createSplitCount();
    farmersOnReusedFarms = createSplitCount();
    mostRequiredReusedFarms = 0;
    mostReusedFarms = 0;
    checkpointFoodActions = createEmptyFoodActions();
  };

  steps.forEach((step, stepIndex) => {
    if (stepIndex === branchStartIndex) {
      finishCheckpoint({ isPhaseFinished: false });
      checkpointCountAtBranchStart = checkpoints.length;
    }

    const totalVillagers =
      step.resources.food +
      step.resources.wood +
      step.resources.gold +
      step.resources.stone +
      step.resources.build;

    if (totalVillagers > 0) {
      captureOpeningFoodNote(step);
      currentVillagers = getVillagersFromResources(step.resources);
    }

    if (step.type === "ageUp") {
      finishCheckpoint({ isPhaseFinished: true });
      currentCheckpointType = getTransitionType(step.age);
      currentUptime = undefined;
      if (step.optional) {
        actions.push({
          stepIndex,
          type: "note",
          content: `Advance to ${getAgeLabel(step.age)}`,
          optional: true,
        });
      }
      return;
    }

    if (step.type === "newAge") {
      const ageType = getAgeType(step.age);
      // Some builds list the same age twice, which must not split the checkpoint
      if (ageType !== currentCheckpointType) {
        finishCheckpoint({ isPhaseFinished: true });
        currentCheckpointType = ageType;
      }
      currentUptime = uptimesByStep.get(step);
      return;
    }

    const farmChanges = getFarmChanges(step, farms);
    farms = farmChanges.farms;
    addToSplitCount(seededFarms, farmChanges.seeded, step.optional);

    // Villagers who leave and return again are only counted once
    const leavingFarmers = countLeavingFarmers(step);
    const leavingOptionalFarmers = Math.min(
      leavingFarmers,
      farmersOnReusedFarms.optional
    );
    farmersOnReusedFarms = {
      required: Math.max(
        0,
        farmersOnReusedFarms.required - leavingFarmers + leavingOptionalFarmers
      ),
      optional: farmersOnReusedFarms.optional - leavingOptionalFarmers,
    };
    addToSplitCount(farmersOnReusedFarms, farmChanges.reused, step.optional);
    mostRequiredReusedFarms = Math.max(
      mostRequiredReusedFarms,
      farmersOnReusedFarms.required
    );
    mostReusedFarms = Math.max(
      mostReusedFarms,
      farmersOnReusedFarms.required + farmersOnReusedFarms.optional
    );

    // Track wildlife-related food actions
    if (step.type === "lure") {
      const targetAnimal = normalizeFoodSource(
        (step as unknown as { animal?: string }).animal
      );

      if (targetAnimal) {
        const rawCount = (step as unknown as { count?: number | string }).count;
        const methodValue = (step as unknown as { method?: string }).method;
        const normalizedMethod =
          methodValue === "push" || methodValue === "villagers"
            ? methodValue
            : targetAnimal === "deer"
            ? "push"
            : "villagers";

        const isPushed = targetAnimal === "deer" && normalizedMethod === "push";
        addToSplitCount(
          isPushed
            ? checkpointFoodActions.pushDeer
            : checkpointFoodActions.takeAssignments[targetAnimal],
          extractPositiveCount(rawCount, 1),
          step.optional
        );
      }
    }

    if (step.type === "newVillagers" || step.type === "moveVillagers") {
      const source = normalizeFoodSource(
        step.type === "newVillagers" ? step.task : step.to
      );
      if (source) {
        addToSplitCount(
          checkpointFoodActions.takeAssignments[source],
          extractPositiveCount(step.count, 1),
          step.optional
        );
      }
    }

    addToSplitCount(mills, countMillsInStep(step, civilization), step.optional);
    if (step.type === "custom" && MILL_PATTERN.test(step.text ?? "")) {
      isMillMentioned = true;
    }

    initialWoodVillagers ??= countVillagersSentToWood(step) || undefined;

    const stepLumberCamps = countBuildingsInStep(step, "lumberCamp");
    addToSplitCount(lumberCamps, stepLumberCamps, step.optional);

    actions.push(
      ...extractBuildingsFromStep(
        step,
        civilization,
        stepIndex,
        firstMillStepIndex
      ),
      ...extractResearchFromStep(step, stepIndex),
      ...extractUnitsFromStep(step, stepIndex),
      ...extractNotesFromStep(step, stepIndex)
    );
  });

  finishCheckpoint({ isPhaseFinished: !continuesInBranches });

  // Show the last age change, even when nothing else happens after it
  const lastShownType = checkpoints.at(-1)?.type ?? "dark_age";
  if (!continuesInBranches && lastShownType !== currentCheckpointType) {
    checkpoints.push({
      type: currentCheckpointType,
      villagers: { ...currentVillagers },
      genericNotes: [],
      uptime: currentUptime,
    });
  }

  return {
    checkpoints,
    branchCheckpoints: checkpoints.slice(checkpointCountAtBranchStart),
  };
}

function groupStepsByAlternatives(
  steps: BuildOrderStep[]
): { decisionText: string; steps: BuildOrderStep[] }[] {
  const alternatives: { decisionText: string; steps: BuildOrderStep[] }[] = [];

  steps.forEach((step) => {
    if (step.type === "decision") {
      alternatives.push({ decisionText: step.text, steps: [] });
    } else {
      alternatives.at(-1)?.steps.push(step);
    }
  });

  return alternatives;
}

export function convertStepsToAlternativeCheckpoints(
  steps: BuildOrderStep[],
  civilization: string
): AlternativeCheckpointPath[] {
  const firstDecisionIndex = steps.findIndex(
    (step) => step.type === "decision"
  );
  if (firstDecisionIndex === -1) {
    return [{ checkpoints: convertStepsToCheckpoints(steps, civilization) }];
  }

  validateAndThrow(steps);

  const commonSteps = steps.slice(0, firstDecisionIndex);
  const alternatives = groupStepsByAlternatives(steps.slice(firstDecisionIndex));
  const alternativesWithSteps = alternatives.filter(
    (alternative) => alternative.steps.length > 0
  );
  const isMillBuiltInEveryBranch =
    alternativesWithSteps.length > 0 &&
    alternativesWithSteps.every((alternative) =>
      alternative.steps.some(
        (step) => countMillsInStep(step, civilization) > 0
      )
    );
  const { checkpoints: commonCheckpoints } = buildCheckpoints(
    commonSteps,
    civilization,
    {
      continuesInBranches: alternativesWithSteps.length > 0,
      isMillBuiltInEveryBranch,
    }
  );

  return alternatives.map((alternative) => ({
    decisionText: alternative.decisionText,
    commonCheckpoints,
    // Each branch is converted together with the steps before it, so that
    // farm totals, mills and the current age carry over
    checkpoints:
      alternative.steps.length > 0
        ? buildCheckpoints(
            [...commonSteps, ...alternative.steps],
            civilization,
            { branchStartIndex: commonSteps.length }
          ).branchCheckpoints
        : [],
  }));
}

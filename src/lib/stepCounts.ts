import { BuildOrderStep } from "@/types/buildFormat";

// Optional steps may be skipped, so they are never added to the required ones
export interface SplitCount {
  required: number;
  optional: number;
}

export interface FarmChanges {
  seeded: number;
  reused: number; // Villagers put on farms that others left earlier
}

export interface FarmState {
  total: number;
  abandoned: number;
}

export function createSplitCount(): SplitCount {
  return { required: 0, optional: 0 };
}

export function addToSplitCount(
  splitCount: SplitCount,
  count: number,
  isOptional = false
) {
  splitCount[isOptional ? "optional" : "required"] += count;
}

export function countBuildingsInStep(
  step: BuildOrderStep,
  buildingType: string
): number {
  if (
    step.type !== "build" &&
    step.type !== "newVillagers" &&
    step.type !== "moveVillagers"
  ) {
    return 0;
  }

  return (step.buildings ?? [])
    .filter((building) => building.type === buildingType)
    .reduce((total, building) => total + (Number(building.count) || 1), 0);
}

/**
 * Farmers work on the farms built in the same step first, then on farms that
 * were left earlier. Only the remaining farmers need new ones. Farms left in an
 * optional step may still be in use, so no other step relies on them.
 */
export function getFarmChanges(
  step: BuildOrderStep,
  farms: FarmState
): FarmChanges & { farms: FarmState } {
  const builtFarms = countBuildingsInStep(step, "farm");
  const remainingFarmers = Math.max(0, countNewFarmers(step) - builtFarms);
  const reused = Math.min(remainingFarmers, farms.abandoned);
  const seeded = builtFarms + remainingFarmers - reused;
  const total = farms.total + seeded;
  const abandoned =
    farms.abandoned - reused + (step.optional ? 0 : countLeavingFarmers(step));

  return {
    seeded,
    reused,
    farms: { total, abandoned: Math.min(total, abandoned) },
  };
}

/**
 * How many farms each step seeds and reuses. Every branch continues from the
 * steps before the first decision.
 */
export function getFarmChangesByStep(
  steps: BuildOrderStep[]
): Map<BuildOrderStep, FarmChanges> {
  const farmChangesByStep = new Map<BuildOrderStep, FarmChanges>();
  let farms: FarmState = { total: 0, abandoned: 0 };
  let farmsAtSplit: FarmState | undefined;

  for (const step of steps) {
    if (step.type === "decision") {
      farmsAtSplit ??= farms;
      farms = farmsAtSplit;
      continue;
    }

    const changes = getFarmChanges(step, farms);
    farms = changes.farms;
    farmChangesByStep.set(step, changes);
  }

  return farmChangesByStep;
}

export function isFarm(task: string | undefined): boolean {
  return /^farms?$/i.test(task ?? "");
}

function countNewFarmers(step: BuildOrderStep): number {
  const isFarmStep =
    (step.type === "moveVillagers" && isFarm(step.to)) ||
    (step.type === "newVillagers" && isFarm(step.task));
  return isFarmStep ? Number(step.count) || 0 : 0;
}

export function countLeavingFarmers(step: BuildOrderStep): number {
  return step.type === "moveVillagers" && isFarm(step.from)
    ? Number(step.count) || 0
    : 0;
}

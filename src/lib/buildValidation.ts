import { BuildOrderStep, Resources } from "@/types/buildFormat";
import { getCollectGoldTaskMetadata } from "@/lib/collectGoldTasks";
import { getAgeLabel, getTechnologyLabel } from "@/lib/gameConstants";
import { pluralize } from "@/lib/pluralization";
import {
  createEmptyResourceSnapshot,
  isSameTask,
  taskToResource,
} from "@/lib/taskUtils";

const PREVIOUS_AGES: Record<string, string> = {
  castleAge: "feudalAge",
  imperialAge: "castleAge",
};

export interface StepProblem {
  stepIndex: number;
  problem: string;
}

export type IndexedBuildStep = {
  step: BuildOrderStep;
  index: number;
};

export function splitIntoAlternativePaths(
  steps: BuildOrderStep[]
): IndexedBuildStep[][] {
  const firstDecisionIndex = steps.findIndex((step) => step.type === "decision");
  const indexedSteps = steps.map((step, index) => ({ step, index }));

  if (firstDecisionIndex === -1) {
    return [indexedSteps];
  }

  const commonSteps = indexedSteps.slice(0, firstDecisionIndex);
  const paths: IndexedBuildStep[][] = [];
  let currentPath: IndexedBuildStep[] = [];

  for (let i = firstDecisionIndex; i < indexedSteps.length; i++) {
    const entry = indexedSteps[i];
    if (entry.step.type === "decision") {
      if (currentPath.length > 0) {
        paths.push([...commonSteps, ...currentPath]);
        currentPath = [];
      }
      continue;
    }
    currentPath.push(entry);
  }

  if (currentPath.length > 0) {
    paths.push([...commonSteps, ...currentPath]);
  }

  if (paths.length === 0) {
    paths.push([...commonSteps]);
  }

  return paths;
}

/** For places that list the problems of all steps together. */
export function formatStepProblem({ stepIndex, problem }: StepProblem): string {
  return `Step ${stepIndex + 1}: ${problem}`;
}

/** Problems that keep a build from being displayed. */
export function validateBuildOrder(steps: BuildOrderStep[]): StepProblem[] {
  // Alternative paths share their first steps, so these are only listed once
  const problems = new Map<string, StepProblem>();
  const addProblem = (stepIndex: number, problem: string) => {
    problems.set(`${stepIndex}|${problem}`, { stepIndex, problem });
  };

  const alternativePaths = splitIntoAlternativePaths(steps);

  // Check for duplicate technology research within each possible path
  for (const path of alternativePaths) {
    const researchedTechs = new Map<string, number>();
    for (const { step, index } of path) {
      if (step.type !== "research") continue;

      // Technologies that are not selected yet are empty
      for (const tech of step.tech?.filter(Boolean) ?? []) {
        const firstIndex = researchedTechs.get(tech.toLowerCase());
        if (firstIndex === undefined) {
          researchedTechs.set(tech.toLowerCase(), index);
        } else {
          addProblem(
            index,
            `${getTechnologyLabel(tech)} is already researched in step ${firstIndex + 1}.`
          );
        }
      }
    }
  }

  steps.forEach((step, index) => {
    const isTextStep = step.type === "custom" || step.type === "decision";
    if (isTextStep && !step.text?.trim()) {
      addProblem(index, "Enter a text.");
    }

    // Every build starts in the Dark Age, so it cannot be researched or reached
    const isAgeStep = step.type === "ageUp" || step.type === "newAge";
    if (isAgeStep && step.age === "darkAge") {
      addProblem(index, "Dark Age is the starting age. Choose a later age.");
    }
  });

  // Check age-related rules within each possible path
  for (const path of alternativePaths) {
    const ageUps = new Map<string, number>();
    const newAgeIndices = new Map<string, number>();

    for (const { step, index } of path) {
      if (step.type === "newAge" && !newAgeIndices.has(step.age)) {
        newAgeIndices.set(step.age, index);
      }
      if (step.type !== "ageUp") continue;

      const firstIndex = ageUps.get(step.age);
      if (firstIndex === undefined) {
        ageUps.set(step.age, index);
      } else {
        addProblem(
          index,
          `${getAgeLabel(step.age)} is already researched in step ${firstIndex + 1}.`
        );
      }
    }

    // The same message in every path, as a shared step only shows it once
    for (const [age, newAgeIndex] of newAgeIndices) {
      const ageUpIndex = ageUps.get(age);
      if (ageUpIndex === undefined || newAgeIndex < ageUpIndex) {
        addProblem(newAgeIndex, `Research ${getAgeLabel(age)} before this step.`);
      }
    }

    for (const [age, previousAge] of Object.entries(PREVIOUS_AGES)) {
      const ageUpIndex = ageUps.get(age);
      if (ageUpIndex === undefined) continue;

      const reachedIndex = newAgeIndices.get(previousAge);
      if (reachedIndex === undefined || ageUpIndex < reachedIndex) {
        addProblem(ageUpIndex, `Reach ${getAgeLabel(previousAge)} before this step.`);
      }
    }
  }

  // Check for invalid villager movements within each possible path
  for (const path of alternativePaths) {
    const pathSteps = path.map(({ step }) => step);

    for (const [pathIndex, { step, index }] of path.entries()) {
      let fromTask: string | undefined;
      let toTask: string | undefined;
      let moveCount = 0;

      if (step.type === "moveVillagers") {
        fromTask = step.from;
        toTask = step.to;
        moveCount = Math.max(0, Number(step.count) || 0);
      } else if (step.type === "collectGold") {
        const metadata = getCollectGoldTaskMetadata(step.task);
        if (metadata?.subType === "moveVillagers") {
          fromTask = metadata.from;
          toTask = metadata.to;
          moveCount = Math.max(0, Number(metadata.count) || 0);
        }
      }

      if (!fromTask || !toTask || moveCount <= 0) {
        continue;
      }

      // Check 1: Cannot move villagers from a task to the same task
      if (isSameTask(fromTask, toTask)) {
        addProblem(
          index,
          `Cannot move villagers from ${fromTask} to ${toTask}. The source and destination tasks are the same.`
        );
        continue; // Skip the second check if this fails
      }

      // Check 2: Must have enough villagers on the source task
      const fromResource = taskToResource(fromTask);
      const previousSteps = pathSteps.slice(0, pathIndex);
      const villagers = calculateResourceDistribution(previousSteps)[fromResource];
      if (villagers < moveCount) {
        addProblem(index, getMissingVillagersProblem(moveCount, fromTask, villagers));
        continue;
      }

      // Optional steps may be skipped, so required steps can't rely on them
      if (step.optional) continue;

      const requiredSteps = previousSteps.filter(({ optional }) => !optional);
      const requiredVillagers =
        calculateResourceDistribution(requiredSteps)[fromResource];
      if (requiredVillagers < moveCount) {
        const problem = getMissingVillagersProblem(
          moveCount,
          fromTask,
          requiredVillagers
        );
        addProblem(index, `If optional steps are skipped: ${problem}`);
      }
    }
  }

  return [...problems.values()];
}

function getMissingVillagersProblem(
  moveCount: number,
  fromTask: string,
  villagers: number
): string {
  return `Cannot move ${moveCount} ${pluralize("villager", moveCount)} from ${fromTask}. Only ${villagers} ${pluralize("villager", villagers)} available on this task.`;
}

/** How many villagers are on each resource after the steps. */
function calculateResourceDistribution(steps: BuildOrderStep[]): Resources {
  const distribution = createEmptyResourceSnapshot();

  for (const step of steps) {
    if (step.type === "newVillagers") {
      const targetResource = taskToResource(step.task);
      const count = Math.max(0, Number(step.count) || 0);
      distribution[targetResource] =
        (distribution[targetResource] || 0) + count;
    } else if (step.type === "moveVillagers") {
      const fromResource = taskToResource(step.from);
      const toResource = taskToResource(step.to);
      const count = Math.max(0, Number(step.count) || 0);

      distribution[fromResource] = Math.max(0, distribution[fromResource] - count);
      distribution[toResource] = (distribution[toResource] || 0) + count;
    } else if (step.type === "collectGold") {
      const metadata = getCollectGoldTaskMetadata(step.task);
      if (!metadata) {
        continue;
      }
      const count = Math.max(0, Number(metadata.count) || 0);
      if (metadata.subType === "newVillagers") {
        distribution.gold = (distribution.gold || 0) + count;
      } else if (metadata.subType === "moveVillagers") {
        const fromResource = taskToResource(metadata.from);
        const toResource = taskToResource(metadata.to);
        distribution[fromResource] = Math.max(0, distribution[fromResource] - count);
        distribution[toResource] = (distribution[toResource] || 0) + count;
      }
    }
  }

  return distribution;
}

/**
 * Validates and throws if there are errors
 * Used by the converter to prevent conversion of invalid builds
 */
export function validateAndThrow(steps: BuildOrderStep[]): void {
  const problems = validateBuildOrder(steps);
  if (problems.length === 0) return;

  throw new Error(
    `Build validation failed:\n${problems.map(formatStepProblem).join("\n")}`
  );
}

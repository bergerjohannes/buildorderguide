import { BuildOrderStep, Resources } from "@/types/buildFormat";
import { getCollectGoldTaskMetadata } from "@/lib/collectGoldTasks";
import { createEmptyResourceSnapshot, taskToResource } from "@/lib/taskUtils";

/**
 * Works out how many villagers are on each resource after every step. Every
 * branch continues from the steps before the first decision.
 */
export function recalculateStepResources(steps: BuildOrderStep[]): BuildOrderStep[] {
  const firstDecisionIndex = steps.findIndex(
    (step) => step.type === "decision"
  );
  if (firstDecisionIndex === -1) {
    return recalculateSegmentResources(steps, createEmptyResourceSnapshot())
      .updatedSteps;
  }

  const commonSegment = steps.slice(0, firstDecisionIndex);
  const { updatedSteps: updatedCommonSteps, finalResources: baseResources } =
    recalculateSegmentResources(commonSegment, createEmptyResourceSnapshot());

  const updatedSteps: BuildOrderStep[] = [...updatedCommonSteps];
  const baseSnapshot = { ...baseResources };

  let index = firstDecisionIndex;
  while (index < steps.length) {
    const decisionStep = steps[index];
    if (decisionStep.type === "decision") {
      updatedSteps.push({
        ...decisionStep,
        resources: { ...baseSnapshot },
      });
      index += 1;
    }

    let nextDecisionIndex = steps.findIndex(
      (step, idx) => idx >= index && step.type === "decision"
    );
    if (nextDecisionIndex === -1) {
      nextDecisionIndex = steps.length;
    }

    const alternativeSegment = steps.slice(index, nextDecisionIndex);
    if (alternativeSegment.length > 0) {
      const { updatedSteps: updatedAlternativeSteps } =
        recalculateSegmentResources(alternativeSegment, baseSnapshot);
      updatedSteps.push(...updatedAlternativeSteps);
    }

    index = nextDecisionIndex;
  }

  return updatedSteps;
}

function applyStepToResources(
  step: BuildOrderStep,
  startingResources: Resources
): { nextResources: Resources; updatedStep: BuildOrderStep } {
  const resources = { ...startingResources };

  switch (step.type) {
    case "newVillagers": {
      const targetResource = taskToResource(step.task);
      const count = Math.max(0, step.count || 0);
      resources[targetResource] = (resources[targetResource] || 0) + count;
      break;
    }
    case "moveVillagers": {
      const fromResource = taskToResource(step.from);
      const toResource = taskToResource(step.to);
      const count = Math.max(0, step.count || 0);
      resources[fromResource] = Math.max(
        0,
        (resources[fromResource] || 0) - count
      );
      resources[toResource] = (resources[toResource] || 0) + count;
      break;
    }
    case "collectGold": {
      const metadata = getCollectGoldTaskMetadata(step.task);
      if (metadata) {
        if (metadata.subType === "newVillagers") {
          const count = Math.max(0, metadata.count);
          resources.gold = (resources.gold || 0) + count;
        } else if (metadata.subType === "moveVillagers") {
          const fromResource = taskToResource(metadata.from);
          const toResource = taskToResource(metadata.to);
          const count = Math.max(0, metadata.count);
          resources[fromResource] = Math.max(
            0,
            (resources[fromResource] || 0) - count
          );
          resources[toResource] = (resources[toResource] || 0) + count;
        }
      }
      break;
    }
    default:
      break;
  }

  const sanitizedResources = {
    food: Math.max(0, resources.food || 0),
    wood: Math.max(0, resources.wood || 0),
    gold: Math.max(0, resources.gold || 0),
    stone: Math.max(0, resources.stone || 0),
    build: Math.max(0, resources.build || 0),
  } satisfies Resources;

  return {
    nextResources: sanitizedResources,
    updatedStep: { ...step, resources: sanitizedResources },
  };
}

function recalculateSegmentResources(
  steps: BuildOrderStep[],
  startingResources: Resources
): { updatedSteps: BuildOrderStep[]; finalResources: Resources } {
  let currentResources = { ...startingResources };
  const updatedSteps: BuildOrderStep[] = [];

  for (const step of steps) {
    const { nextResources, updatedStep } = applyStepToResources(
      step,
      currentResources
    );
    updatedSteps.push(updatedStep);
    currentResources = nextResources;
  }

  return { updatedSteps, finalResources: currentResources };
}

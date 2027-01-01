import { BuildOrderStep } from "@/types/buildFormat";

export interface AgeSection {
  title: string;
  steps: BuildOrderStep[];
  isTransition?: boolean;
  uptime?: number; // When the age is reached, in seconds
  nextUptime?: number; // When an advance reaches the next age, in seconds
}

export interface AlternativePath {
  decisionText?: string;
  sections: AgeSection[];
}

export function groupStepsByAge(
  steps: BuildOrderStep[],
  uptimesByStep: Map<BuildOrderStep, number>,
  startingAge = "Dark Age",
  startingUptime?: number
): AgeSection[] {
  const sections: AgeSection[] = [];
  let currentSteps: BuildOrderStep[] = [];
  let currentSectionTitle = startingAge;
  let currentUptime = startingUptime;
  let isInTransition = currentSectionTitle.startsWith("Advance to");

  steps.forEach((step) => {
    if (step.type === "ageUp") {
      // Add ageUp step to current section (research belongs to current age)
      currentSteps.push(step);

      // Save current section with the ageUp step
      sections.push({
        title: currentSectionTitle,
        steps: [...currentSteps],
        uptime: currentUptime,
      });
      currentSteps = [];
      currentUptime = undefined;

      // Start transition phase
      currentSectionTitle = `Advance to ${getAgeTitle(step.age)}`;
      isInTransition = true;
    } else if (step.type === "newAge") {
      // End transition phase, save "Advance to [Age]" section, even without steps
      if (isInTransition) {
        sections.push({
          title: currentSectionTitle,
          steps: [...currentSteps],
          isTransition: true,
          nextUptime: uptimesByStep.get(step),
        });
        currentSteps = [];
      }

      // Start actual age section
      currentSectionTitle = getAgeTitle(step.age);
      currentUptime = uptimesByStep.get(step);
      isInTransition = false;
    } else {
      // Regular step - add to current accumulation
      currentSteps.push(step);
    }
  });

  // Add any remaining steps, or only the title when the last step starts a section
  const lastStepType = steps.at(-1)?.type;
  if (
    currentSteps.length > 0 ||
    lastStepType === "newAge" ||
    lastStepType === "ageUp"
  ) {
    sections.push({
      title: currentSectionTitle,
      steps: currentSteps,
      isTransition: isInTransition,
      uptime: currentUptime,
    });
  }

  return sections;
}

export function groupStepsByAlternatives(
  steps: BuildOrderStep[],
  uptimesByStep: Map<BuildOrderStep, number>
): AlternativePath[] {
  const alternatives: AlternativePath[] = [];
  const firstDecisionIndex = steps.findIndex(
    (step) => step.type === "decision"
  );
  const stepsBeforeFirstDecision = steps.slice(0, firstDecisionIndex);
  const ageAtFirstDecision = getCurrentAge(stepsBeforeFirstDecision);
  const lastAgeStep = stepsBeforeFirstDecision.findLast(
    (step) => step.type === "ageUp" || step.type === "newAge"
  );
  const uptimeAtFirstDecision = lastAgeStep && uptimesByStep.get(lastAgeStep);

  const branches: { decisionText: string; steps: BuildOrderStep[] }[] = [];

  steps.slice(firstDecisionIndex).forEach((step) => {
    if (step.type === "decision") {
      branches.push({ decisionText: step.text, steps: [] });
    } else {
      branches.at(-1)?.steps.push(step);
    }
  });

  // Branches repeat the current age, so the shared steps don't end on its title
  const hasBranchSteps = branches.some((branch) => branch.steps.length > 0);
  const sharedSections = groupStepsByAge(stepsBeforeFirstDecision, uptimesByStep);
  if (hasBranchSteps && sharedSections.at(-1)?.steps.length === 0) {
    sharedSections.pop();
  }
  if (sharedSections.length > 0) {
    alternatives.push({ sections: sharedSections });
  }

  branches.forEach((branch) => {
    alternatives.push({
      decisionText: branch.decisionText,
      sections: groupStepsByAge(
        branch.steps,
        uptimesByStep,
        ageAtFirstDecision,
        uptimeAtFirstDecision
      ),
    });
  });

  return alternatives;
}

function getCurrentAge(steps: BuildOrderStep[]): string {
  let currentAge = "Dark Age";

  steps.forEach((step) => {
    if (step.type === "ageUp") {
      currentAge = `Advance to ${getAgeTitle(step.age)}`;
    } else if (step.type === "newAge") {
      currentAge = getAgeTitle(step.age);
    }
  });

  return currentAge;
}

function getAgeTitle(age: string): string {
  switch (age) {
    case "feudalAge":
      return "Feudal Age";
    case "castleAge":
      return "Castle Age";
    default:
      return "Imperial Age";
  }
}

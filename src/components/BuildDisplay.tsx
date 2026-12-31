"use client";

import React from "react";
import { Build } from "@/types/build";
import { BuildOrderStep } from "@/types/buildFormat";
import BuildStepRenderer from "./BuildStepRenderer";
import EmptyState from "@/components/EmptyState";
import DecisionHeader from "@/components/DecisionHeader";
import ResourceIcon from "@/components/ResourceIcon";
import Image from "next/image";
import { formatStepProblem, validateBuildOrder } from "@/lib/buildValidation";
import { getFarmChangesByStep } from "@/lib/stepCounts";
import { formatUptime, getUptimesByStep } from "@/lib/uptime";
import { getAgeColorClass } from "@/lib/ageColors";
import ValidationWarnings from "@/components/ValidationWarnings";

interface BuildDisplayProps {
  build: Build;
}

interface AgeSection {
  title: string;
  steps: BuildOrderStep[];
  isTransition?: boolean;
  uptime?: number; // When the age is reached, in seconds
}

interface AlternativePath {
  decisionText?: string;
  sections: AgeSection[];
}

export default function BuildDisplay({ build }: BuildDisplayProps) {
  if (!build.build || build.build.length === 0) {
    return <EmptyState text="No build steps defined for this build." />;
  }

  // If there are problems, show only these and don't render the build
  const problems = validateBuildOrder(build.build);
  if (problems.length > 0) {
    return (
      <ValidationWarnings
        messages={problems.map(formatStepProblem)}
        title="Cannot Display Build Order"
      />
    );
  }

  const uptimesByStep = getUptimesByStep(build.build, build.civilization);

  const groupStepsByAge = (
    steps: BuildOrderStep[],
    startingAge?: string,
    startingUptime?: number
  ): AgeSection[] => {
    const sections: AgeSection[] = [];
    let currentSteps: BuildOrderStep[] = [];
    let currentSectionTitle = startingAge || "Dark Age";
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
        // End transition phase, save "Advance to [Age]" section
        if (isInTransition && currentSteps.length > 0) {
          sections.push({
            title: currentSectionTitle,
            steps: [...currentSteps],
            isTransition: true,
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

    // Add any remaining steps, or only the title when the last step reaches an age
    if (currentSteps.length > 0 || steps.at(-1)?.type === "newAge") {
      sections.push({
        title: currentSectionTitle,
        steps: currentSteps,
        isTransition: isInTransition,
        uptime: currentUptime,
      });
    }

    return sections;
  };

  const getCurrentAge = (steps: BuildOrderStep[]): string => {
    let currentAge = "Dark Age";

    steps.forEach((step) => {
      if (step.type === "ageUp") {
        currentAge = `Advance to ${getAgeTitle(step.age)}`;
      } else if (step.type === "newAge") {
        currentAge = getAgeTitle(step.age);
      }
    });

    return currentAge;
  };

  const groupStepsByAlternatives = (
    steps: BuildOrderStep[]
  ): AlternativePath[] => {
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
    const sharedSections = groupStepsByAge(stepsBeforeFirstDecision).filter(
      (section) => section.steps.length > 0 || !hasBranchSteps
    );
    if (sharedSections.length > 0) {
      alternatives.push({ sections: sharedSections });
    }

    branches.forEach((branch) => {
      alternatives.push({
        decisionText: branch.decisionText,
        sections: groupStepsByAge(
          branch.steps,
          ageAtFirstDecision,
          uptimeAtFirstDecision
        ),
      });
    });

    return alternatives;
  };

  const getUsedResources = (steps: BuildOrderStep[]): string[] => {
    const allResourceTypes = ["food", "wood", "gold", "stone", "build"];
    const usedResources = new Set<string>();

    steps.forEach((step) => {
      allResourceTypes.forEach((resourceType) => {
        if (step.resources[resourceType as keyof typeof step.resources] > 0) {
          usedResources.add(resourceType);
        }
      });
    });

    // Return in consistent order
    return allResourceTypes.filter((resource) => usedResources.has(resource));
  };

  // Check if build has decision steps
  const hasDecisions = build.build.some((step) => step.type === "decision");

  const alternatives = hasDecisions
    ? groupStepsByAlternatives(build.build)
    : null;
  const ageSections = hasDecisions ? null : groupStepsByAge(build.build);
  const usedResources = getUsedResources(build.build);
  const farmChangesByStep = getFarmChangesByStep(build.build);

  // Check which specific resources changed compared to previous step
  const getResourceVisibility = (
    current: BuildOrderStep,
    previous: BuildOrderStep | null
  ): Record<string, boolean> => {
    if (!previous || !current.resources || !previous.resources) {
      // Show all resources for first step
      return {
        food: true,
        wood: true,
        gold: true,
        stone: true,
        build: true,
      };
    }

    return {
      food: current.resources.food !== previous.resources.food,
      wood: current.resources.wood !== previous.resources.wood,
      gold: current.resources.gold !== previous.resources.gold,
      stone: current.resources.stone !== previous.resources.stone,
      build: current.resources.build !== previous.resources.build,
    };
  };

  const calculateVillagerCount = ({ resources }: BuildOrderStep): number =>
    resources.food +
    resources.wood +
    resources.gold +
    resources.stone +
    resources.build;

  // Render function for age sections (each section becomes its own table)
  const renderAgeSection = (
    section: AgeSection,
    sectionIndex: number,
    previousStep: { current: BuildOrderStep | null }
  ) => (
    <div
      key={sectionIndex}
      className={`${getAgeColorClass(section.title)} bg-background rounded-default shadow-default overflow-hidden overflow-x-auto`}
    >
      <table className="w-full table-auto">
        <thead>
          <tr className="bg-age">
            <th className="py-3 px-4 sm:px-6 sm:py-4 text-left text-sm font-semibold text-foreground rounded-tl-default">
              <div className="flex items-center space-x-2">
                {section.isTransition ? (
                  // For "Advance to [Age]" sections, show previous age → next age
                  <div className="flex items-center space-x-1">
                    {section.title.includes("Feudal") && (
                      <>
                        <Image
                          src="/images/Ages/dark_age_de.png"
                          alt="Dark Age"
                          width={24}
                          height={24}
                        />
                        <span className="text-foreground text-sm font-bold">→</span>
                        <Image
                          src="/images/Ages/feudal_age_de.png"
                          alt="Feudal Age"
                          width={24}
                          height={24}
                        />
                      </>
                    )}
                    {section.title.includes("Castle") && (
                      <>
                        <Image
                          src="/images/Ages/feudal_age_de.png"
                          alt="Feudal Age"
                          width={24}
                          height={24}
                        />
                        <span className="text-foreground text-sm font-bold">→</span>
                        <Image
                          src="/images/Ages/castle_age_de.png"
                          alt="Castle Age"
                          width={24}
                          height={24}
                        />
                      </>
                    )}
                    {section.title.includes("Imperial") && (
                      <>
                        <Image
                          src="/images/Ages/castle_age_de.png"
                          alt="Castle Age"
                          width={24}
                          height={24}
                        />
                        <span className="text-foreground text-sm font-bold">→</span>
                        <Image
                          src="/images/Ages/imperial_age_de.png"
                          alt="Imperial Age"
                          width={24}
                          height={24}
                        />
                      </>
                    )}
                  </div>
                ) : (
                  // For regular age sections, show single age icon
                  <>
                    {section.title.includes("Dark") && (
                      <Image
                        src="/images/Ages/dark_age_de.png"
                        alt="Dark Age"
                        width={24}
                        height={24}
                      />
                    )}
                    {section.title.includes("Feudal") && (
                      <Image
                        src="/images/Ages/feudal_age_de.png"
                        alt="Feudal Age"
                        width={24}
                        height={24}
                      />
                    )}
                    {section.title.includes("Castle") && (
                      <Image
                        src="/images/Ages/castle_age_de.png"
                        alt="Castle Age"
                        width={24}
                        height={24}
                      />
                    )}
                    {section.title.includes("Imperial") && (
                      <Image
                        src="/images/Ages/imperial_age_de.png"
                        alt="Imperial Age"
                        width={24}
                        height={24}
                      />
                    )}
                  </>
                )}
                <span className="font-semibold text-foreground text-pretty hidden sm:inline">
                  {section.title}
                </span>
                {section.uptime !== undefined && (
                  <span className="text-xs sm:text-sm text-foreground/70 font-medium text-pretty">
                    {formatUptime(section.uptime)}
                  </span>
                )}
              </div>
            </th>
            {/* Without steps, only the title is shown */}
            {section.steps.length > 0 && (
              <>
                {usedResources.map((resource) => (
                  <th
                    key={resource}
                    className="py-3 px-1 sm:px-4 text-center align-middle w-[1%] whitespace-nowrap min-w-[2rem] sm:min-w-[3rem]"
                  >
                    <div className="w-4 h-4 sm:w-6 sm:h-6 mx-auto">
                      <ResourceIcon resource={resource} width={16} height={16} />
                    </div>
                  </th>
                ))}
                <th className="py-3 px-3 text-center align-middle w-[1%] whitespace-nowrap rounded-tr-default hidden sm:table-cell">
                  <div className="flex items-center justify-center">
                    <Image
                      src="/images/Res/Aoe2de_villagers.png"
                      alt="Total Villagers"
                      width={16}
                      height={16}
                    />
                  </div>
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="bg-age/40">
          {section.steps.map((step, stepIndex) => {
            const currentVillagerCount = calculateVillagerCount(step);
            const resourceVisibility = getResourceVisibility(
              step,
              previousStep.current
            );
            const component = (
              <BuildStepRenderer
                key={`${sectionIndex}-${stepIndex}`}
                step={step}
                index={stepIndex}
                usedResources={usedResources}
                currentVillagerCount={currentVillagerCount}
                farmChanges={farmChangesByStep.get(step)}
                resourceVisibility={resourceVisibility}
              />
            );
            previousStep.current = step;
            return component;
          })}
        </tbody>
      </table>
    </div>
  );

  if (hasDecisions && alternatives) {
    // Render alternative paths
    return (
      <div className="space-y-6">
        {alternatives.map((alternative, altIndex) => (
          <div key={altIndex} className="space-y-4">
            {alternative.decisionText && (
              <DecisionHeader text={alternative.decisionText} />
            )}

            {/* Alternative Content */}
            <div className="space-y-6">
              {(() => {
                const previousStep = { current: null as BuildOrderStep | null };
                return alternative.sections.map((section, sectionIndex) =>
                  renderAgeSection(
                    section,
                    sectionIndex,
                    previousStep
                  )
                );
              })()}
            </div>
          </div>
        ))}
      </div>
    );
  } else {
    // Render single path (no decisions)
    return (
      <div className="space-y-6">
        {(() => {
          const previousStep = { current: null as BuildOrderStep | null };
          return ageSections!.map((section, sectionIndex) =>
            renderAgeSection(
              section,
              sectionIndex,
              previousStep
            )
          );
        })()}
      </div>
    );
  }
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

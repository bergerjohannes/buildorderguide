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
import {
  AgeSection,
  groupStepsByAge,
  groupStepsByAlternatives,
} from "@/lib/ageSections";
import AgeSectionIcons from "@/components/AgeSectionIcons";
import ValidationWarnings from "@/components/ValidationWarnings";

interface BuildDisplayProps {
  build: Build;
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
    ? groupStepsByAlternatives(build.build, uptimesByStep)
    : null;
  const ageSections = hasDecisions ? null : groupStepsByAge(build.build, uptimesByStep);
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
                <AgeSectionIcons section={section} />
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
                return alternative.sections.filter(isNotEmptyAdvance).map((section, sectionIndex) =>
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
          return ageSections!.filter(isNotEmptyAdvance).map((section, sectionIndex) =>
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

// An advance without steps is only needed in the timeline
function isNotEmptyAdvance({ isTransition, steps }: AgeSection): boolean {
  return !isTransition || steps.length > 0;
}

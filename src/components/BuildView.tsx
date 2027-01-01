"use client";

import React from "react";
import EmptyState from "@/components/EmptyState";
import BuildDisplay from "@/components/BuildDisplay";
import BuildTimeline from "@/components/BuildTimeline";
import AlternativeCheckpointDisplay, {
  BuildPhase,
} from "@/components/AlternativeCheckpointDisplay";
import {
  AlternativeCheckpointPath,
  Build,
  Checkpoint,
} from "@/types/build";
import {
  convertStepsToAlternativeCheckpoints,
  convertStepsToCheckpoints,
} from "@/lib/buildConverter";
import { validateBuildOrder } from "@/lib/buildValidation";
import { recalculateStepResources } from "@/lib/stepResources";
import ValidationWarnings from "@/components/ValidationWarnings";

type ViewMode = "steps" | "checkpoints" | "timeline";

const VIEW_MODES: { value: ViewMode; label: string }[] = [
  { value: "steps", label: "Steps" },
  { value: "checkpoints", label: "Checkpoints" },
  { value: "timeline", label: "Timeline" },
];

interface BuildViewProps {
  build: Build | null | undefined;
  className?: string;
  initialViewMode?: ViewMode;
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
  showToggle?: boolean;
  isFullWidth?: boolean; // Lets the timeline use the whole window
}

const ViewToggle = ({
  viewMode,
  onToggle,
  showToggle,
}: {
  viewMode: ViewMode;
  onToggle: (mode: ViewMode) => void;
  showToggle: boolean;
}) => {
  if (!showToggle) return null;

  return (
    <div className="flex justify-center mb-6">
      <div className="bg-muted rounded-default p-1 inline-flex shadow-default">
        {VIEW_MODES.map(({ value, label }) => (
          <button
            key={value}
            onClick={() => onToggle(value)}
            className={`px-4 py-2 rounded-default text-sm font-medium transition-all ${
              viewMode === value
                ? "bg-background text-foreground shadow-default dark:bg-interactive-hover"
                : "text-foreground/70 hover:text-foreground dark:bg-muted dark:hover:bg-interactive-hover"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default function BuildView({
  build,
  className,
  initialViewMode = "steps",
  viewMode: controlledViewMode,
  onViewModeChange,
  showToggle,
  isFullWidth = false,
}: BuildViewProps) {
  const normalizedSteps = React.useMemo(
    () => (build?.build ? recalculateStepResources(build.build) : []),
    [build]
  );

  const normalizedBuild = React.useMemo(() => {
    if (!build) return null;
    if (!build.build) return build;
    return { ...build, build: normalizedSteps };
  }, [build, normalizedSteps]);

  const [internalViewMode, setInternalViewMode] =
    React.useState<ViewMode>(initialViewMode);

  const buildIdentifier = React.useMemo(
    () => normalizedBuild?.id ?? JSON.stringify(normalizedBuild ?? null),
    [normalizedBuild]
  );

  React.useEffect(() => {
    setInternalViewMode(initialViewMode);
  }, [initialViewMode, buildIdentifier]);

  const isControlled = controlledViewMode !== undefined;
  const viewMode = controlledViewMode ?? internalViewMode;

  const handleToggle = React.useCallback(
    (mode: ViewMode) => {
      if (!isControlled) {
        setInternalViewMode(mode);
      }
      onViewModeChange?.(mode);
    },
    [isControlled, onViewModeChange]
  );

  const supportsNewFormat = Array.isArray(normalizedBuild?.build);
  const stepCount = normalizedBuild?.build?.length ?? 0;

  // Check for validation errors to determine if we should show the toggle
  const hasValidationErrors = React.useMemo(() => {
    if (!normalizedBuild?.build || normalizedBuild.build.length === 0)
      return false;
    return validateBuildOrder(normalizedBuild.build).length > 0;
  }, [normalizedBuild]);

  const showViewToggle =
    showToggle !== undefined
      ? showToggle
      : supportsNewFormat && !hasValidationErrors;

  const checkpointsContent = React.useMemo(() => {
    if (!normalizedBuild) {
      return <EmptyState text="No build data available." />;
    }

    if (supportsNewFormat) {
      if (!normalizedBuild.build || normalizedBuild.build.length === 0) {
        return <EmptyState text="No build steps defined for this build." />;
      }

      let alternatives: AlternativeCheckpointPath[] | null = null;
      let checkpoints: Checkpoint[] = [];

      try {
        const hasDecisions = normalizedBuild.build.some(
          (step) => step.type === "decision"
        );

        if (hasDecisions) {
          alternatives = convertStepsToAlternativeCheckpoints(
            normalizedBuild.build,
            normalizedBuild.civilization
          );
        } else {
          checkpoints = convertStepsToCheckpoints(
            normalizedBuild.build,
            normalizedBuild.civilization
          );
        }
      } catch (error) {
        // If conversion fails, show error message
        const errorMessage =
          error instanceof Error ? error.message : "An unknown error occurred";
        return (
          <>
            <ValidationWarnings
              messages={[errorMessage]}
              title="Cannot Display Checkpoint View"
            />
            <p className="text-foreground/60 text-sm text-center">
              Please switch to Steps view to see the build.
            </p>
          </>
        );
      }

      if (alternatives) {
        return <AlternativeCheckpointDisplay alternatives={alternatives} />;
      }

      return (
        <div className="space-y-6">
          {checkpoints.map((checkpoint, index, all) => (
            <BuildPhase
              key={index}
              checkpoint={checkpoint}
              index={index}
              previousCheckpoint={index > 0 ? all[index - 1] : undefined}
            />
          ))}
        </div>
      );
    }

    return <EmptyState text="No build data defined for this build." />;
  }, [normalizedBuild, supportsNewFormat]);

  const stepsContent = React.useMemo(() => {
    if (!normalizedBuild) {
      return <EmptyState text="No build data available." />;
    }

    if (!supportsNewFormat) {
      return <EmptyState text="No build steps defined for this build." />;
    }

    if (stepCount === 0) {
      return <EmptyState text="No build steps defined for this build." />;
    }
    // The steps view lists the validation errors instead of the build
    return viewMode === "timeline" && !hasValidationErrors ? (
      <BuildTimeline build={normalizedBuild} />
    ) : (
      <BuildDisplay build={normalizedBuild} />
    );
  }, [
    normalizedBuild,
    supportsNewFormat,
    stepCount,
    viewMode,
    hasValidationErrors,
  ]);

  const isCheckpointsView =
    !supportsNewFormat || (viewMode === "checkpoints" && !hasValidationErrors);
  const content = isCheckpointsView ? checkpointsContent : stepsContent;
  const isTimelineView = viewMode === "timeline" && !hasValidationErrors;

  return (
    <div className={className}>
      <ViewToggle
        viewMode={viewMode}
        onToggle={handleToggle}
        showToggle={showViewToggle}
      />
      {isFullWidth && !isTimelineView ? (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">{content}</div>
      ) : (
        content
      )}
    </div>
  );
}

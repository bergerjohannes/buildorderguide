"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Navigation from "@/components/Navigation";
import Button from "@/components/Button";
import Dropdown from "@/components/Dropdown";
import LoadingSpinner from "@/components/LoadingSpinner";
import EmptyState from "@/components/EmptyState";
import Header from "@/components/Header";
import ImageSelector from "@/components/ImageSelector";
import ConfirmationDialog from "@/components/ConfirmationDialog";
import ErrorModal from "@/components/ErrorModal";
import BuildView from "@/components/BuildView";
import { useAuth } from "@/contexts/AuthContext";
import DatabaseService from "@/lib/database";
import { Build } from "@/types/build";
import { BuildOrderStep, Resources, Building } from "@/types/buildFormat";
import { getAttributeOptions, translateAttribute } from "@/lib/attributes";
import civData from "@/data/civData.json";
import {
  GAME_CONSTANTS,
  getBuildingLabel,
  getTaskLabel,
  getTechnologyLabel,
  isSameTechnology,
  getAgeLabel,
  getUnitLabel,
  getResourceLabel,
  getTradeActionLabel,
} from "@/lib/gameConstants";
import { convertTaskToReadableText } from "@/lib/stepParser";
import {
  COLLECT_GOLD_TASK_METADATA,
  COLLECT_GOLD_VARIANTS,
  CollectGoldVariant,
} from "@/lib/collectGoldTasks";
import { describeBuildStep } from "@/lib/stepDescriptions";
import { recalculateStepResources } from "@/lib/stepResources";
import { toTitleCaseLabel } from "@/lib/text";
import { getBuildStatusLabel, normalizeBuildStatus } from "@/lib/buildStatus";
import { SINGLE_UNIT_ONLY_UNITS } from "@/lib/specialUnits";
import { OFFICIAL_PUBLISHER_ID } from "@/lib/constants";
import { validateBuildOrder } from "@/lib/buildValidation";

type StepType = BuildOrderStep["type"];

const buildsAreEqual = (a: Build | null, b: Build | null) => {
  if (!a || !b) {
    return a === b;
  }
  return JSON.stringify(a) === JSON.stringify(b);
};

type BuildUpdateOptions = {
  skipResourceRecalculation?: boolean;
};

const normalizeStepTextContent = (step: BuildOrderStep): BuildOrderStep => {
  if (
    (step.type === "custom" || step.type === "decision") &&
    typeof step.text === "string"
  ) {
    const normalizedText = toTitleCaseLabel(step.text);
    if (normalizedText !== step.text) {
      return {
        ...step,
        text: normalizedText,
      };
    }
  }

  return step;
};

const normalizeBuildTextContent = (build: Build): Build => {
  if (!Array.isArray(build.build)) {
    return build;
  }

  let changed = false;
  const normalizedSteps = build.build.map((step) => {
    const normalizedStep = normalizeStepTextContent(step);
    if (normalizedStep !== step) {
      changed = true;
    }
    return normalizedStep;
  });

  return changed ? { ...build, build: normalizedSteps } : build;
};

interface StepEditorProps {
  step: BuildOrderStep;
  index: number;
  totalSteps: number;
  civilization: string | undefined;
  onUpdate: (
    index: number,
    step: BuildOrderStep,
    options?: BuildUpdateOptions
  ) => void;
  onDelete: (index: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  draggingIndex: number | null;
  onDragStart: (index: number) => void;
  onDragEnd: () => void;
  focusedDecisionIndex: number | null;
  onDecisionFocusChange: (index: number | null) => void;
}


const COLLECT_GOLD_VARIANT_OPTIONS = COLLECT_GOLD_VARIANTS.map((value) => ({
  value,
  label: convertTaskToReadableText(value),
}));

const NEW_VILLAGER_TASKS = [
  "boar",
  "sheep",
  "deer",
  "chicken",
  "fox",
  "berries",
  "farms",
  "wood",
  "shoreFish",
  "gold",
  "stone",
  "stragglerTree",
  "forward",
  "foodUnderTC",
  "build",
] as const;
const DEFAULT_NEW_VILLAGER_TASK = NEW_VILLAGER_TASKS.includes("sheep")
  ? "sheep"
  : NEW_VILLAGER_TASKS[0];
const SORTED_NEW_VILLAGER_TASKS = [...NEW_VILLAGER_TASKS].sort((a, b) =>
  getTaskLabel(a).localeCompare(getTaskLabel(b))
);
const VILLAGER_TASK_ALIASES: Record<
  string,
  (typeof NEW_VILLAGER_TASKS)[number]
> = {
  farm: "farms",
};

function normalizeVillagerTaskValue(taskValue?: string): string {
  const trimmed = (taskValue || "").trim();
  if (!trimmed) {
    return "";
  }

  const normalized = trimmed.toLowerCase();
  const alias = VILLAGER_TASK_ALIASES[normalized];
  if (alias) {
    return alias;
  }

  const matched = NEW_VILLAGER_TASKS.find(
    (value) => value.toLowerCase() === normalized
  );
  return matched ?? trimmed;
}

const EXCLUDED_UNIT_VALUES = new Set([
  "villager",
  "rathaMelee",
  "konnikDismounted",
  "warChariotFocusFire",
  "warChariotBarrage",
]);
const UNIT_OPTIONS = [
  { value: "", label: "Select unit..." },
  ...GAME_CONSTANTS.units.filter(
    ({ value, label }) =>
      !label.toLowerCase().startsWith("elite") &&
      !EXCLUDED_UNIT_VALUES.has(value) &&
      value !== "warChariot"
  ),
  { value: "warChariot", label: "War Chariot" },
];

const MOVE_VILLAGER_ALLOWED_BUILDINGS = [
  "mill",
  "folwark",
  "lumberCamp",
  "miningCamp",
  "dock",
  "muleCart",
  "townCenter",
] as const;
const SORTED_MOVE_VILLAGER_BUILDINGS = [...MOVE_VILLAGER_ALLOWED_BUILDINGS].sort(
  (a, b) => getBuildingLabel(a).localeCompare(getBuildingLabel(b))
);
const ALL_BUILDING_TYPES = GAME_CONSTANTS.buildings.map(({ value }) => value);

function isMoveVillagerBuildingAllowed(
  building: string,
  civilization: string | undefined
): boolean {
  // Poles use folwark instead of mill
  if (civilization === "Poles" && building === "mill") return false;

  // Armenians and Georgians use mule cart instead of lumber camp and mining camp
  if ((civilization === "Armenians" || civilization === "Georgians") &&
    (building === "lumberCamp" || building === "miningCamp")) return false;

  // Only Armenians and Georgians can build mule cart
  if (civilization !== "Armenians" && civilization !== "Georgians" && building === "muleCart") return false;

  // Only Poles can build folwark
  if (civilization !== "Poles" && building === "folwark") return false;

  return true;
}

function getFilteredBuildingsForCivilization(
  civilization: string | undefined
): readonly string[] {
  const buildings = [...MOVE_VILLAGER_ALLOWED_BUILDINGS];
  return buildings.filter((b) => isMoveVillagerBuildingAllowed(b, civilization));
}

function isBuildingAllowed(
  building: string,
  civilization: string | undefined
): boolean {
  // Poles use folwark instead of mill
  if (civilization === "Poles" && building === "mill") return false;

  // Armenians and Georgians use mule cart instead of lumber camp and mining camp
  if ((civilization === "Armenians" || civilization === "Georgians") &&
    (building === "lumberCamp" || building === "miningCamp")) return false;

  // Only Armenians and Georgians can build mule cart
  if (civilization !== "Armenians" && civilization !== "Georgians" && building === "muleCart") return false;

  // Only Poles can build folwark
  if (civilization !== "Poles" && building === "folwark") return false;

  // Only Hindustanis and Persians can build caravanserai
  if (civilization !== "Hindustanis" && civilization !== "Persians" && building === "caravanserai") return false;

  // Sicilians cannot build watch tower, guard tower, or keep
  if (civilization === "Sicilians" &&
    (building === "watchTower" || building === "guardTower" || building === "keep")) return false;

  // Only Sicilians can build donjon
  if (civilization !== "Sicilians" && building === "donjon") return false;

  // Only Portuguese can build feitoria
  if (civilization !== "Portuguese" && building === "feitoria") return false;

  // Only Bulgarians can build krepost
  if (civilization !== "Bulgarians" && building === "krepost") return false;

  // Armenians and Georgians can build fortified church (not monastery)
  if ((civilization === "Armenians" || civilization === "Georgians") && building === "monastery") return false;
  if (civilization !== "Armenians" && civilization !== "Georgians" && building === "fortifiedChurch") return false;

  // Only Malay can build harbor
  if (civilization !== "Malay" && building === "harbor") return false;

  // Only Khitans can build pasture
  if (civilization !== "Khitans" && building === "pasture") return false;

  return true;
}

const COUNT_OPTIONS = Array.from({ length: 10 }, (_, index) =>
  String(index + 1)
);
const COUNT_OPTIONS_WITH_INFINITY = [...COUNT_OPTIONS, "∞"];
const DEER_COUNT_OPTIONS = COUNT_OPTIONS.slice(0, 5);
const TRADE_COUNT_OPTIONS = Array.from({ length: 10 }, (_, index) =>
  String((index + 1) * 100)
);

const STEP_TYPE_OPTIONS: { value: StepType; label: string }[] = [
  { value: "newVillagers", label: "New Villagers" },
  { value: "moveVillagers", label: "Move Villagers" },
  { value: "research", label: "Research" },
  { value: "ageUp", label: "Age Up" },
  { value: "newAge", label: "New Age" },
  { value: "build", label: "New Building" },
  { value: "custom", label: "Custom" },
  { value: "trade", label: "Trade" },
  { value: "lure", label: "Lure" },
  { value: "trainUnit", label: "Train Unit" },
  { value: "collectGold", label: "Collect Gold" },
  { value: "decision", label: "Decision" },
];

const AGE_ORDER = ["darkAge", "feudalAge", "castleAge", "imperialAge"] as const;
const DEFAULT_AGE = AGE_ORDER[1] ?? "feudalAge";
// Every build starts in the Dark Age, so it cannot be researched or reached
const AGE_OPTIONS = GAME_CONSTANTS.ages
  .filter((age) => age.value !== "darkAge")
  .map(({ value }) => ({ value, label: getAgeLabel(value) }));

// Advancing to an age has its own step
const RESEARCHABLE_TECHNOLOGIES = GAME_CONSTANTS.technologies
  .map(({ value }) => value)
  .filter((tech) => !AGE_ORDER.some((age) => age === tech));

const getDefaultBuildingType = () =>
  GAME_CONSTANTS.buildings[0]?.value || "house";

function getUnusedBuildingType(buildings: Building[]): string | undefined {
  return ALL_BUILDING_TYPES.find(
    (type) => !buildings.some((building) => building.type === type)
  );
}

const createDefaultResources = (): Resources => ({
  food: 0,
  wood: 0,
  gold: 0,
  stone: 0,
  build: 0,
});

const withPreviousResources = (
  step: BuildOrderStep,
  previousResources?: Resources
): BuildOrderStep =>
  previousResources ? { ...step, resources: { ...previousResources } } : step;

const createAgeStep = (
  type: "ageUp" | "newAge",
  age: string,
  previousResources?: Resources
): BuildOrderStep =>
  withPreviousResources(
    {
      type,
      age,
      resources: createDefaultResources(),
    },
    previousResources
  );

// New steps are added at the end, so they continue the shared steps and the last
// alternative, but not the alternatives before it
const getStepsOfLastPath = (steps: BuildOrderStep[]): BuildOrderStep[] => {
  const firstDecisionIndex = steps.findIndex((step) => step.type === "decision");
  if (firstDecisionIndex === -1) return steps;

  const lastDecisionIndex = steps.findLastIndex(
    (step) => step.type === "decision"
  );
  return [
    ...steps.slice(0, firstDecisionIndex),
    ...steps.slice(lastDecisionIndex + 1),
  ];
};

const getNextAgeForBuild = (steps: BuildOrderStep[] = []): string => {
  let lastAge: string = AGE_ORDER[0];

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (step.type === "ageUp" || step.type === "newAge") {
      lastAge = step.age || lastAge;
      break;
    }
  }

  const currentIndex = AGE_ORDER.findIndex((age) => age === lastAge);
  if (currentIndex === -1) {
    return DEFAULT_AGE;
  }

  return AGE_ORDER[Math.min(currentIndex + 1, AGE_ORDER.length - 1)];
};

const getLastResearchedAge = (steps: BuildOrderStep[] = []): string => {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (step.type === "ageUp") {
      return step.age || DEFAULT_AGE;
    }
  }

  return DEFAULT_AGE;
};

const createDefaultStep = (type: StepType): BuildOrderStep => {
  const baseResources = createDefaultResources();

  switch (type) {
    case "moveVillagers":
      return {
        type,
        from: DEFAULT_NEW_VILLAGER_TASK,
        to: "wood",
        count: 1,
        resources: baseResources,
      };
    case "lure":
      return {
        type,
        animal: "deer",
        count: 1,
        method: "push",
        resources: baseResources,
      };
    case "research":
      return {
        type,
        tech: [""],
        resources: baseResources,
      };
    case "ageUp":
    case "newAge":
      return {
        type,
        age: DEFAULT_AGE,
        resources: baseResources,
      };
    case "build":
      return {
        type,
        buildings: [{ type: "house", count: 1 }],
        resources: baseResources,
      };
    case "custom":
      return {
        type,
        text: "",
        resources: baseResources,
      };
    case "trade":
      return {
        type,
        action: "sell",
        resource: "food",
        count: 100,
        resources: baseResources,
      };
    case "trainUnit":
      return {
        type,
        unit: "militia",
        count: 1,
        resources: baseResources,
      };
    case "collectGold":
      return {
        type,
        task: COLLECT_GOLD_VARIANTS[0],
        count: 1,
        resources: baseResources,
      };
    case "decision":
      return {
        type,
        text: "",
        resources: baseResources,
      };
    case "newVillagers":
    default:
      return {
        type: "newVillagers",
        task: DEFAULT_NEW_VILLAGER_TASK,
        count: 1,
        resources: baseResources,
      };
  }
};

const ensureBuildSteps = (build: Build): Build => ({
  ...build,
  build: build.build ? recalculateStepResources(build.build) : [],
});

// Step Editor Components - Defined before main component so they can be used in hooks
function StepActionLabel({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center h-10 px-1 rounded-default bg-muted text-xs font-semibold uppercase tracking-wide text-foreground">
      {text}
    </span>
  );
}

const sentenceInputClass =
  "py-1 text-xs bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground text-foreground";

function StepToken({
  label,
  children,
}: {
  label?: string;
  children: React.ReactNode;
}) {
  const content =
    typeof children === "string" ? (
      <span className="text-xs font-semibold text-foreground leading-tight">
        {children}
      </span>
    ) : (
      children
    );

  return (
    <div className="flex items-center gap-2 bg-muted px-1 py-1 rounded-default">
      {label ? (
        <span className="text-xs font-semibold text-foreground whitespace-nowrap">
          {label}
        </span>
      ) : null}
      {content}
    </div>
  );
}

function ConnectorToken({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
      {children}
    </span>
  );
}

function SentenceContainer({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function StepTokenButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center justify-center h-10 px-1 rounded-default bg-muted text-xs font-semibold uppercase tracking-wide text-foreground hover:text-foreground hover:bg-muted/80 dark:hover:bg-interactive-hover transition-colors cursor-pointer"
    >
      {children}
    </button>
  );
}

export default function BuilderEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { currentUser, loading: isAuthLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [selectedBuild, setSelectedBuild] = useState<Build | null>(null);
  const [originalBuild, setOriginalBuild] = useState<Build | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isImageLoading, setIsImageLoading] = useState(false);
  const [publishedBuild, setPublishedBuild] = useState<Build | null>(null);
  const [availableImages, setAvailableImages] = useState<string[]>([]);
  const [imagesLoading, setImagesLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [buildToDelete, setBuildToDelete] = useState<string | null>(null);
  const [isChoosingStepType, setIsChoosingStepType] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [focusedDecisionIndex, setFocusedDecisionIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; message: string }>({
    isOpen: false,
    message: "",
  });
  const hasUnsavedChanges = useMemo(
    () =>
      selectedBuild !== null &&
      originalBuild !== null &&
      !buildsAreEqual(ensureBuildSteps(selectedBuild), originalBuild),
    [selectedBuild, originalBuild]
  );
  const normalizedSelectedBuildStatus = selectedBuild
    ? normalizeBuildStatus(selectedBuild.status)
    : null;
  const previousBuildIdRef = React.useRef<string | null>(null);
  const latestImageRequestRef = React.useRef(0);

  useEffect(() => {
    setIsChoosingStepType(false);
    setFocusedDecisionIndex(null);
    const nextBuildId = selectedBuild?.id ?? null;
    if (previousBuildIdRef.current !== nextBuildId) {
      setDraggingIndex(null);
      previousBuildIdRef.current = nextBuildId;
    }
  }, [selectedBuild]);

  const civilizations = civData.civilizations;
  const civOptions = [
    { value: "Generic", icon: "/images/Civs/generic.png" },
    { value: "Meso", icon: "/images/Civs/meso.png" },
    { value: "South American", icon: "/images/Civs/south american.png" },
    ...civilizations.map((civ: { name: string }) => ({
      value: civ.name,
      icon: `/images/Civs/${civ.name.toLowerCase()}.png`,
    })),
  ];

  const difficultyOptions = [
    { value: "1", label: "Beginner" },
    { value: "2", label: "Intermediate" },
    { value: "3", label: "Advanced" },
  ];

  const attributeOptions = getAttributeOptions();

  const applyBuildUpdate = useCallback(
    (build: Build, options?: BuildUpdateOptions) => {
      const shouldSkipRecalculation = options?.skipResourceRecalculation;
      const normalizedForState = shouldSkipRecalculation
        ? build
        : ensureBuildSteps(build);

      setSelectedBuild(normalizedForState);
    },
    []
  );

  const addAttribute = (attribute: string) => {
    if (!attribute || !selectedBuild) return;
    const currentAttributes = selectedBuild.attributes || [];
    if (!currentAttributes.includes(attribute)) {
      updateBuild({
        ...selectedBuild,
        attributes: [...currentAttributes, attribute],
      });
    }
  };

  const handleDecisionFocusChange = useCallback((index: number | null) => {
    setFocusedDecisionIndex(index);
  }, []);

  const removeAttribute = (attributeToRemove: string) => {
    if (!selectedBuild) return;
    const currentAttributes = selectedBuild.attributes || [];
    updateBuild({
      ...selectedBuild,
      attributes: currentAttributes.filter(
        (attr) => attr !== attributeToRemove
      ),
    });
  };

  const loadAvailableImages = useCallback(async () => {
    try {
      setImagesLoading(true);
      const images = await DatabaseService.getListOfAllAvailableImages();
      setAvailableImages(images);
    } catch {
      // Error handled by UI state
    } finally {
      setImagesLoading(false);
    }
  }, []);

  const loadSelectedBuild = useCallback(async () => {
    if (!currentUser?.uid || !id) {
      return;
    }

    try {
      setLoading(true);
      setLoadError(null);
      const userBuilds = await DatabaseService.loadBuilds(
        currentUser.uid === OFFICIAL_PUBLISHER_ID ? undefined : currentUser.uid
      );
      let matchingBuild = userBuilds.find((build) => build.id === id);

      if (!matchingBuild) {
        try {
          const fallback = await DatabaseService.loadBuildWithId(id);
          if (fallback.publisher && fallback.publisher !== currentUser.uid && currentUser.uid !== OFFICIAL_PUBLISHER_ID) {
            setSelectedBuild(null);
            setOriginalBuild(null);
            setLoadError("Build not found or you do not have access to it.");
            return;
          }
          matchingBuild = fallback;
        } catch {
          setSelectedBuild(null);
          setOriginalBuild(null);
          setLoadError("Build not found or you do not have access to it.");
          return;
        }
      }

      if (!matchingBuild) {
        setSelectedBuild(null);
        setOriginalBuild(null);
        setLoadError("Build not found or you do not have access to it.");
        return;
      }

      if (!matchingBuild.status) {
        matchingBuild.status = "draft";
      }

      const normalizedBuild = ensureBuildSteps(matchingBuild);
      setSelectedBuild(normalizedBuild);
      setOriginalBuild(JSON.parse(JSON.stringify(normalizedBuild)));

      // Load published version if it exists
      const published = await DatabaseService.loadPublishedVersionOfBuild(id);
      setPublishedBuild(published ? ensureBuildSteps(published) : null);
    } catch {
      setLoadError("Failed to load build. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, id]);

  useEffect(() => {
    if (currentUser && id) {
      loadSelectedBuild();
    }
  }, [currentUser, id, loadSelectedBuild]);

  useEffect(() => {
    loadAvailableImages();
  }, [loadAvailableImages]);

  // Warning for unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = "";
        return "";
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && hasUnsavedChanges) {
        // This handles tab switching - we can't show a confirmation dialog here
        // but we can at least store the state for recovery
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [hasUnsavedChanges]);

  // Blocks the action buttons until the action is done, so saves cannot overlap
  const runBuildAction = async (action: () => Promise<unknown>) => {
    setIsSaving(true);
    try {
      await action();
    } finally {
      setIsSaving(false);
    }
  };

  const saveBuild = async (build: Build): Promise<Build | null> => {
    const sanitizedBuild = normalizeBuildTextContent(build);
    try {
      // Check if there's a published version and if draft differs from it
      let status = sanitizedBuild.status;
      if (publishedBuild) {
        const draftCopy = JSON.parse(JSON.stringify(sanitizedBuild));
        const publishedCopy = JSON.parse(JSON.stringify(publishedBuild));

        // Ignore fields that differ without the author changing anything
        for (const field of ["status", "updatedAt", "avg_rating", "number_of_ratings"]) {
          delete draftCopy[field];
          delete publishedCopy[field];
        }

        const hasChanges = JSON.stringify(draftCopy) !== JSON.stringify(publishedCopy);
        status = hasChanges ? "changed" : "published";
      }

      await DatabaseService.saveBuildWithId(sanitizedBuild.id, { ...sanitizedBuild, status });
      const normalized = ensureBuildSteps({ ...sanitizedBuild, status });
      // Keep edits made while saving, they stay marked as unsaved
      setSelectedBuild((current) => {
        if (current === build) return normalized;
        return current && { ...current, status };
      });
      setOriginalBuild(JSON.parse(JSON.stringify(normalized)));
      return normalized;
    } catch (error) {
      console.error("Failed to save build:", error);
      setErrorModal({ isOpen: true, message: "Failed to save build. Please try again." });
      return null;
    }
  };

  const validateBuildForPublish = useCallback((build: Build): string[] => {
    const errors: string[] = [];
    const civ = build.civilization;

    // Check required fields for publishing
    if (!build.title || build.title.trim() === "") {
      errors.push("Title is required to publish.");
    }

    if (!build.author || build.author.trim() === "") {
      errors.push("Author is required to publish.");
    }

    if (!build.description || build.description.trim() === "") {
      errors.push("Description is required to publish.");
    }

    if (!build.difficulty) {
      errors.push("Difficulty is required to publish.");
    }

    if (!build.attributes || build.attributes.length === 0) {
      errors.push("At least one attribute is required to publish.");
    }

    if (!build.imageURL || build.imageURL.trim() === "") {
      errors.push("Image is required to publish.");
    }

    if (!build.build) {
      return errors;
    }

    // First, run the comprehensive validation that includes duplicate tech checks
    const validationResult = validateBuildOrder(build.build, civ);
    if (!validationResult.isValid) {
      const validationErrorMessages = validationResult.errors
        .filter((e) => e.severity === "error")
        .map((e) => e.message);
      errors.push(...validationErrorMessages);
    }

    // Then check for building-specific errors
    build.build.forEach((step, index) => {
      const stepNum = index + 1;

      if (step.type === "newVillagers") {
        const typedStep = step as Extract<BuildOrderStep, { type: "newVillagers" }>;
        if (typedStep.buildings) {
          typedStep.buildings.forEach((b) => {
            if (!isBuildingAllowed(b.type, civ)) {
              errors.push(
                `Step ${stepNum}: Building '${getBuildingLabel(
                  b.type
                )}' is not allowed for ${civ}.`
              );
            }
          });
        }
      } else if (step.type === "moveVillagers") {
        const typedStep = step as Extract<BuildOrderStep, { type: "moveVillagers" }>;
        if (typedStep.buildings) {
          typedStep.buildings.forEach((b) => {
            if (!isMoveVillagerBuildingAllowed(b.type, civ)) {
              errors.push(
                `Step ${stepNum}: Building '${getBuildingLabel(
                  b.type
                )}' is not allowed for ${civ}.`
              );
            }
          });
        }
      }
    });

    return errors;
  }, []);

  const publishBuild = async (buildId: string) => {
    if (!selectedBuild) {
      return;
    }

    // Save first before validating and publishing
    const savedBuild = await saveBuild(selectedBuild);
    if (!savedBuild) {
      // Error already shown by saveBuild
      return;
    }

    // Validate after saving
    const validationErrors = validateBuildForPublish(savedBuild);
    if (validationErrors.length > 0) {
      setErrorModal({
        isOpen: true,
        message: `Cannot publish build due to the following errors:\n\n${validationErrors.join(
          "\n"
        )}`,
      });
      return;
    }

    // Now publish
    try {
      await DatabaseService.publishBuildWithId(buildId);
      const updatedBuild = { ...savedBuild, status: "published" };
      // Keep edits made while publishing, they stay marked as unsaved
      setSelectedBuild((current) => current && { ...current, status: "published" });
      setOriginalBuild(JSON.parse(JSON.stringify(updatedBuild)));
      setPublishedBuild(JSON.parse(JSON.stringify(updatedBuild)));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Failed to publish build";
      setErrorModal({ isOpen: true, message: errorMessage });
    }
  };

  const unpublishBuild = async (buildId: string) => {
    try {
      await DatabaseService.unpublishBuildWithId(buildId);
      // Only the status was saved, so any unsaved edits stay marked as unsaved
      setSelectedBuild((prev) => (prev ? { ...prev, status: "draft" } : null));
      setOriginalBuild((prev) => (prev ? { ...prev, status: "draft" } : null));
      setPublishedBuild(null);
    } catch {
      setErrorModal({ isOpen: true, message: "Failed to unpublish build. Please try again." });
    }
  };

  const handleDeleteBuild = (buildId: string) => {
    setBuildToDelete(buildId);
    setShowDeleteConfirm(true);
  };

  const confirmDeleteBuild = async () => {
    if (!buildToDelete) return;

    try {
      await DatabaseService.deleteBuildWithId(buildToDelete);

      if (selectedBuild?.id === buildToDelete) {
        setSelectedBuild(null);
        setOriginalBuild(null);
        router.replace("/builder");
      }
    } catch (error) {
      console.error("Failed to delete build:", error);
      setErrorModal({ isOpen: true, message: "Failed to delete build. Please try again." });
    } finally {
      setShowDeleteConfirm(false);
      setBuildToDelete(null);
    }
  };

  const cancelDeleteBuild = () => {
    setShowDeleteConfirm(false);
    setBuildToDelete(null);
  };

  const updateBuild = (updatedBuild: Build, options?: BuildUpdateOptions) => {
    applyBuildUpdate(updatedBuild, options);
  };

  const selectImage = async (imageName: string | undefined) => {
    latestImageRequestRef.current += 1;
    const request = latestImageRequestRef.current;
    setIsImageLoading(true);

    try {
      const imageURL = imageName
        ? await DatabaseService.getImageURLWithName(imageName)
        : "";

      // Another image was picked while this one was loading
      if (latestImageRequestRef.current !== request) return;

      // Only the image is set, so edits made while it was loading are kept
      setSelectedBuild((current) => current && { ...current, imageURL });
    } catch (error) {
      if (latestImageRequestRef.current !== request) return;
      console.error("Failed to load image URL:", error);
      setErrorModal({ isOpen: true, message: "Failed to load the image. Please try again." });
    } finally {
      if (latestImageRequestRef.current === request) {
        setIsImageLoading(false);
      }
    }
  };

  const addStep = (build: Build, type: StepType) => {
    const steps = build.build ? [...build.build] : [];
    const newStep = createDefaultStep(type);
    const previousResources = steps[steps.length - 1]?.resources;

    if (previousResources) {
      newStep.resources = { ...previousResources };
    }

    const updatedBuild = {
      ...build,
      build: [...steps, newStep],
    };

    updateBuild(updatedBuild);
  };

  const addAgeUpSteps = (build: Build) => {
    const steps = build.build ? [...build.build] : [];
    const previousResources = steps[steps.length - 1]?.resources;
    const nextAge = getNextAgeForBuild(getStepsOfLastPath(steps));

    const ageUpStep = createAgeStep("ageUp", nextAge, previousResources);
    const newAgeStep = createAgeStep("newAge", nextAge, previousResources);

    const updatedBuild = {
      ...build,
      build: [...steps, ageUpStep, newAgeStep],
    };

    updateBuild(updatedBuild);
  };

  const addNewAgeStep = (build: Build) => {
    const steps = build.build ? [...build.build] : [];
    const previousResources = steps[steps.length - 1]?.resources;
    const lastResearchedAge = getLastResearchedAge(getStepsOfLastPath(steps));

    const newAgeStep = createAgeStep(
      "newAge",
      lastResearchedAge,
      previousResources
    );

    const updatedBuild = {
      ...build,
      build: [...steps, newAgeStep],
    };

    updateBuild(updatedBuild);
  };

  const handleStepTypeSelection = (type: StepType) => {
    if (!selectedBuild) {
      return;
    }

    if (type === "ageUp") {
      addAgeUpSteps(selectedBuild);
    } else if (type === "newAge") {
      addNewAgeStep(selectedBuild);
    } else {
      addStep(selectedBuild, type);
    }
    setIsChoosingStepType(false);
  };

  const updateStep = useCallback(
    (
      build: Build,
      stepIndex: number,
      step: BuildOrderStep,
      options?: BuildUpdateOptions
    ) => {
      const steps = build.build ? [...build.build] : [];
      steps[stepIndex] = step;

      const updatedBuild = {
        ...build,
        build: steps,
      };

      applyBuildUpdate(updatedBuild, options);
    },
    [applyBuildUpdate]
  );

  const deleteStep = useCallback(
    (build: Build, stepIndex: number) => {
      const steps = (build.build || []).filter((_, index) => index !== stepIndex);

      const updatedBuild = {
        ...build,
        build: steps,
      };

      applyBuildUpdate(updatedBuild);
    },
    [applyBuildUpdate]
  );

  const moveStep = useCallback(
    (fromIndex: number, toIndex: number): number | null => {
      if (!selectedBuild || !selectedBuild.build) return null;

      const steps = selectedBuild.build;
      if (fromIndex < 0 || fromIndex >= steps.length) return null;

      let targetIndex = Math.max(0, Math.min(toIndex, steps.length));
      if (fromIndex < targetIndex) {
        targetIndex -= 1;
      }
      if (targetIndex === fromIndex) return null;

      const reorderedSteps = [...steps];
      const [movedStep] = reorderedSteps.splice(fromIndex, 1);
      reorderedSteps.splice(targetIndex, 0, movedStep);

      const updatedBuild = {
        ...selectedBuild,
        build: reorderedSteps,
      };

      applyBuildUpdate(updatedBuild);
      return targetIndex;
    },
    [selectedBuild, applyBuildUpdate]
  );

  const handleDragStart = useCallback((index: number) => {
    setDraggingIndex(index);
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggingIndex(null);
  }, []);

  const handleDragReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      const nextIndex = moveStep(fromIndex, toIndex);
      if (nextIndex === null) return;
      setDraggingIndex(nextIndex);
    },
    [moveStep]
  );

  const groupedStepElements = useGroupedStepElements(
    selectedBuild,
    updateStep,
    deleteStep,
    handleDragReorder,
    draggingIndex,
    handleDragStart,
    handleDragEnd,
    focusedDecisionIndex,
    handleDecisionFocusChange
  );

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="flex justify-center py-12">
          <LoadingSpinner />
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="max-w-5xl mx-auto py-6 sm:px-6 lg:px-8">
          <div className="px-4 py-6 sm:px-0">
            <Header
              text="Builder Access Required"
              subtitle="Please log in to access the build builder."
            />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      {/* Mobile restriction message */}
      <div className="sm:hidden min-h-[50vh] flex items-center justify-center px-4">
        <div className="text-center space-y-4 max-w-md">
          <h2 className="text-xl font-bold text-foreground">Desktop Only</h2>
          <p className="text-foreground/70">
            The build editor requires a larger screen for the best experience.
            Please access this page from a tablet or desktop computer.
          </p>
        </div>
      </div>
      {/* Desktop view */}
      <main className="hidden sm:block max-w-5xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0 space-y-6">
          <Header text="Builder" />

          {loading ? (
            <div className="flex justify-center py-12">
              <LoadingSpinner />
            </div>
          ) : loadError ? (
            <EmptyState text={loadError} />
          ) : !selectedBuild ? (
            <EmptyState text="Select a build from the builder home." />
          ) : (
            <div className="space-y-8">
              <div className="rounded-default border border-foreground/10 bg-background/60 p-4 sm:p-6 shadow-default">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">
                      Editing build
                    </p>
                    <h2 className="text-2xl font-semibold text-foreground">
                      {selectedBuild.title || "Untitled build"}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/80">
                      <span className="inline-flex items-center rounded-default bg-muted px-3 py-1 font-medium text-foreground">
                        Status: {getBuildStatusLabel(selectedBuild.status)}
                      </span>
                      {hasUnsavedChanges && (
                        <span className="inline-flex items-center rounded-default bg-foreground/10 px-3 py-1 font-semibold text-foreground">
                          Unsaved changes
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    {hasUnsavedChanges && (
                      <Button
                        type="button"
                        disabled={isSaving || isImageLoading}
                        onClick={() => runBuildAction(() => saveBuild(selectedBuild))}
                      >
                        Save
                      </Button>
                    )}
                    {normalizedSelectedBuildStatus === "draft" ? (
                      <Button
                        type="button"
                        disabled={isSaving || isImageLoading}
                        onClick={() => runBuildAction(() => publishBuild(selectedBuild.id))}
                      >
                        Publish
                      </Button>
                    ) : normalizedSelectedBuildStatus === "changed" ? (
                      <>
                        <Button
                          type="button"
                          disabled={isSaving || isImageLoading}
                          onClick={() => runBuildAction(() => publishBuild(selectedBuild.id))}
                        >
                          Publish Changes
                        </Button>
                        <Button
                          type="button"
                          disabled={isSaving}
                          onClick={() => runBuildAction(() => unpublishBuild(selectedBuild.id))}
                        >
                          Unpublish
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        disabled={isSaving}
                        onClick={() => runBuildAction(() => unpublishBuild(selectedBuild.id))}
                      >
                        Unpublish
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="danger"
                      disabled={isSaving}
                      onClick={() => handleDeleteBuild(selectedBuild.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    value={selectedBuild.title}
                    onChange={(e) =>
                      updateBuild({
                        ...selectedBuild,
                        title: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground"
                  />
                </div>

                <Dropdown
                  value={selectedBuild.civilization}
                  onChange={(value) =>
                    updateBuild({
                      ...selectedBuild,
                      civilization: value,
                    })
                  }
                  options={civOptions}
                  label="Civilization"
                />

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Author
                  </label>
                  <input
                    type="text"
                    value={selectedBuild.author || ""}
                    onChange={(e) =>
                      updateBuild({
                        ...selectedBuild,
                        author: e.target.value,
                      })
                    }
                    placeholder="Enter author name..."
                    className="w-full px-3 py-2 bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Source
                  </label>
                  <input
                    type="text"
                    value={selectedBuild.source || ""}
                    onChange={(e) =>
                      updateBuild({
                        ...selectedBuild,
                        source: e.target.value,
                      })
                    }
                    placeholder="Enter source (e.g., YouTube channel, website, etc.)..."
                    className="w-full px-3 py-2 bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Description
                  </label>
                  <textarea
                    value={selectedBuild.description || ""}
                    onChange={(e) =>
                      updateBuild({
                        ...selectedBuild,
                        description: e.target.value,
                      })
                    }
                    placeholder="Enter build description..."
                    rows={3}
                    className="w-full px-3 py-2 bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default focus:outline-none focus:ring-2 focus:ring-foreground resize-none"
                  />
                </div>

                <Dropdown
                  value={selectedBuild.difficulty?.toString()}
                  onChange={(value) =>
                    updateBuild({
                      ...selectedBuild,
                      difficulty: isNaN(Number(value))
                        ? value
                        : Number(value),
                    })
                  }
                  options={difficultyOptions}
                  label="Difficulty"
                  placeholder="Select difficulty..."
                />

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Attributes
                  </label>
                  <div className="space-y-2">
                    {selectedBuild.attributes &&
                      selectedBuild.attributes.length > 0 && (
                        <div className="flex flex-wrap gap-2 mb-2">
                          {selectedBuild.attributes.map((attribute) => {
                            const label = translateAttribute(attribute) || attribute;
                            return (
                              <span
                                key={attribute}
                                className="inline-flex items-center bg-muted text-foreground text-sm px-3 py-1 rounded-default"
                              >
                                {label}
                                <button
                                  onClick={() => removeAttribute(attribute)}
                                  className="ml-2 text-cancel hover:text-cancel rounded-default dark:bg-muted dark:hover:bg-interactive-hover"
                                >
                                  &times;
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    {(() => {
                      const selectedAttributes = selectedBuild.attributes || [];
                      const availableAttributeOptions = attributeOptions.filter(
                        (option) => !selectedAttributes.includes(option.value)
                      );

                      if (availableAttributeOptions.length === 0) {
                        return (
                          <p className="text-sm text-foreground/60">
                            All attributes selected.
                          </p>
                        );
                      }

                      return (
                        <Dropdown
                          value=""
                          onChange={(value) => value && addAttribute(value)}
                          options={availableAttributeOptions}
                          placeholder="Add attribute..."
                        />
                      );
                    })()}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Build Image
                  </label>
                  <ImageSelector
                    availableImages={availableImages}
                    selectedImage={selectedBuild.imageURL}
                    onImageSelect={selectImage}
                    loading={imagesLoading}
                  />
                </div>

                <div>
                  <h3 className="text-md font-medium text-foreground mb-1">
                    Steps
                  </h3>
                </div>

                <div className="space-y-4">
                  {groupedStepElements}

                  <div className="flex justify-center">
                    {isChoosingStepType ? (
                      <div className="flex flex-wrap justify-center gap-2">
                        {STEP_TYPE_OPTIONS.map((option) => (
                          <Button
                            key={option.value}
                            type="button"
                            onClick={() => handleStepTypeSelection(option.value)}
                          >
                            {option.label}
                          </Button>
                        ))}
                      </div>
                    ) : (
                      <Button
                        type="button"
                        aria-label="Add step"
                        onClick={() => setIsChoosingStepType(true)}
                      >
                        +
                      </Button>
                    )}
                  </div>
                </div>

                <div className="pt-6 border-t border-muted">
                  <h3 className="text-md font-medium text-foreground mb-3">
                    Preview
                  </h3>
                  <BuildView
                    key={selectedBuild.id}
                    build={selectedBuild}
                    className="space-y-6"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <ConfirmationDialog
        isOpen={showDeleteConfirm}
        title="Delete Build"
        message={`Are you sure you want to delete "${buildToDelete && selectedBuild?.id === buildToDelete
          ? selectedBuild?.title || "this build"
          : "this build"
          }"? This action cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={() => runBuildAction(confirmDeleteBuild)}
        isBusy={isSaving}
        onCancel={cancelDeleteBuild}
        isDestructive={true}
      />

      <ErrorModal
        isOpen={errorModal.isOpen}
        message={errorModal.message}
        onClose={() => setErrorModal({ isOpen: false, message: "" })}
      />
    </div>
  );
}

const StepEditor = React.memo(function StepEditor({
  step,
  index,
  totalSteps,
  civilization,
  onUpdate,
  onDelete,
  onReorder,
  draggingIndex,
  onDragStart,
  onDragEnd,
  focusedDecisionIndex,
  onDecisionFocusChange,
}: StepEditorProps) {
  const decisionInputRef = React.useRef<HTMLInputElement | null>(null);
  const decisionCaretPositionRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (step.type !== "decision") {
      return;
    }

    if (focusedDecisionIndex !== index) {
      return;
    }

    const input = decisionInputRef.current;
    if (!input) {
      return;
    }

    const caretPosition =
      decisionCaretPositionRef.current ?? input.selectionStart ?? input.value.length;

    input.focus({ preventScroll: true });
    input.setSelectionRange(caretPosition, caretPosition);
    decisionCaretPositionRef.current = caretPosition;
  }, [focusedDecisionIndex, index, step]);

  const updateStep = (updatedStep: BuildOrderStep) => onUpdate(index, updatedStep);

  const renderSentence = () => {
    switch (step.type) {
      case "newVillagers": {
        const buildings = step.buildings || [];
        const task = normalizeVillagerTaskValue(step.task);
        const villagerCount = Number(step.count) || 1;
        const unusedBuildingType = getUnusedBuildingType(buildings);

        const updateBuildings = (nextBuildings: Building[]) =>
          updateStep({ ...step, buildings: nextBuildings });

        const handleTaskChange = (nextTask: string) => {
          if (nextTask === "boar") {
            updateStep({ ...step, task: nextTask, count: 1 });
          } else if (nextTask === "build") {
            updateStep({
              ...step,
              task: nextTask,
              count: 1,
              buildings:
                buildings.length > 0
                  ? buildings
                  : [{ type: getDefaultBuildingType(), count: 1 }],
            });
          } else {
            updateStep({ ...step, task: nextTask });
          }
        };

        const countSelect = (
          <CountSelect
            count={step.count}
            onChange={(count) => updateStep({ ...step, count })}
          />
        );
        const taskToken = (
          <StepToken>
            <TaskSelect task={step.task} onChange={handleTaskChange} />
          </StepToken>
        );
        const buildingTokens = buildings.map((building, buildingIndex) => (
          <React.Fragment key={buildingIndex}>
            {buildingIndex > 0 && <ConnectorToken>&</ConnectorToken>}
            <BuildingToken
              buildings={buildings}
              buildingIndex={buildingIndex}
              types={ALL_BUILDING_TYPES}
              isTypeAllowed={(type) => isBuildingAllowed(type, civilization)}
              onChange={updateBuildings}
              isRemovable={task !== "build" || buildings.length > 1}
            />
          </React.Fragment>
        ));
        const addBuildingButton = buildings.length < 2 && unusedBuildingType && (
          <StepTokenButton
            onClick={() =>
              updateBuildings([
                ...buildings,
                { type: unusedBuildingType, count: 1 },
              ])
            }
          >
            +
          </StepTokenButton>
        );

        if (task === "build") {
          return (
            <SentenceContainer>
              <StepToken>
                <StepWord>{villagerCount}</StepWord>
              </StepToken>
              {taskToken}
              {buildingTokens}
              {addBuildingButton}
            </SentenceContainer>
          );
        }

        const renderCount = () => {
          switch (task) {
            case "boar":
              return (
                <StepToken>
                  <StepWord>
                    {villagerCount} {villagerCount === 1 ? "LURES" : "LURE"}
                  </StepWord>
                </StepToken>
              );
            case "farms":
              return (
                <StepToken>
                  <div className="flex items-center gap-1">
                    {countSelect}
                    <StepWord>{villagerCount === 1 ? "SEEDS" : "SEED"}</StepWord>
                  </div>
                </StepToken>
              );
            case "forward":
              return (
                <StepToken>
                  <div className="flex items-center gap-1">
                    <StepWord>THE NEXT</StepWord>
                    {countSelect}
                    <StepWord>
                      {villagerCount === 1 ? "VILLAGER" : "VILLAGERS"} GO
                    </StepWord>
                  </div>
                </StepToken>
              );
            case "foodUnderTC":
              return (
                <>
                  <StepToken>{countSelect}</StepToken>
                  <StepToken>
                    <StepWord>GO TO</StepWord>
                  </StepToken>
                </>
              );
            default:
              return (
                <>
                  <StepToken>{countSelect}</StepToken>
                  <ConnectorToken>on</ConnectorToken>
                </>
              );
          }
        };

        return (
          <SentenceContainer>
            {buildings.length > 0 && (
              <>
                <StepActionLabel text="Build" />
                {buildingTokens}
                <ConnectorToken>&</ConnectorToken>
              </>
            )}
            {renderCount()}
            {taskToken}
            {addBuildingButton}
          </SentenceContainer>
        );
      }
      case "moveVillagers": {
        const buildings = step.buildings || [];
        const updateBuildings = (nextBuildings: Building[]) =>
          updateStep({ ...step, buildings: nextBuildings });

        return (
          <SentenceContainer>
            <StepToken>
              <CountSelect
                count={step.count}
                onChange={(count) => updateStep({ ...step, count })}
              />
            </StepToken>
            <ConnectorToken>from</ConnectorToken>
            <StepToken>
              <TaskSelect
                task={step.from}
                onChange={(from) => updateStep({ ...step, from })}
              />
            </StepToken>
            <ConnectorToken>→</ConnectorToken>
            <StepToken>
              <TaskSelect
                task={step.to}
                onChange={(to) => updateStep({ ...step, to })}
              />
            </StepToken>
            {buildings.length > 0 && (
              <>
                <ConnectorToken>&</ConnectorToken>
                <StepActionLabel text="Build" />
              </>
            )}
            {buildings.map((building, buildingIndex) => (
              <React.Fragment key={buildingIndex}>
                {buildingIndex > 0 && <ConnectorToken>&</ConnectorToken>}
                <BuildingToken
                  buildings={buildings}
                  buildingIndex={buildingIndex}
                  types={SORTED_MOVE_VILLAGER_BUILDINGS}
                  isTypeAllowed={(type) =>
                    isMoveVillagerBuildingAllowed(type, civilization)
                  }
                  onChange={updateBuildings}
                  isRemovable
                />
              </React.Fragment>
            ))}
            {buildings.length === 0 && (
              <StepTokenButton
                onClick={() =>
                  updateBuildings([
                    {
                      type: getFilteredBuildingsForCivilization(civilization)[0],
                      count: 1,
                    },
                  ])
                }
              >
                +
              </StepTokenButton>
            )}
          </SentenceContainer>
        );
      }
      case "lure": {
        // New lure steps push deer, but the default build and older ones differ
        const isDeerPush =
          (step.animal || "deer").toLowerCase() === "deer" &&
          step.method !== "villagers";
        if (!isDeerPush) {
          return (
            <SentenceContainer>
              <StepActionLabel
                text={describeBuildStep({ ...step, optional: undefined }, index)}
              />
            </SentenceContainer>
          );
        }

        return (
          <SentenceContainer>
            <StepActionLabel text="Push" />
            <StepToken>
              <CountSelect
                count={step.count}
                options={DEER_COUNT_OPTIONS}
                onChange={(count) =>
                  updateStep({ ...step, animal: "deer", method: "push", count })
                }
              />
            </StepToken>
            <StepToken>
              <StepWord>DEER WITH YOUR SCOUT</StepWord>
            </StepToken>
          </SentenceContainer>
        );
      }
      case "research": {
        const techs = step.tech?.length > 0 ? step.tech : [""];
        const updateTechs = (tech: string[]) => updateStep({ ...step, tech });

        return (
          <SentenceContainer>
            <StepActionLabel text="Research" />
            {techs.map((tech, techIndex) => (
              <React.Fragment key={techIndex}>
                {techIndex > 0 && <ConnectorToken>&</ConnectorToken>}
                <StepToken>
                  <div className="relative">
                    <StepSelect
                      value={tech}
                      options={[
                        { value: "", label: "Select technology..." },
                        ...RESEARCHABLE_TECHNOLOGIES.filter(
                          (value) =>
                            value === tech || !isSameTechnology(value, tech)
                        ).map((value) => ({
                          value,
                          label: getTechnologyLabel(value),
                          disabled: techs.some(
                            (item, itemIndex) =>
                              itemIndex !== techIndex &&
                              isSameTechnology(item, value)
                          ),
                        })),
                      ]}
                      currentLabel={getTechnologyLabel(tech)}
                      onChange={(value) =>
                        updateTechs(
                          techs.map((item, itemIndex) =>
                            itemIndex === techIndex ? value : item
                          )
                        )
                      }
                      className="w-32 pr-6"
                    />
                    {techs.length > 1 && (
                      <RemoveButton
                        label="Remove technology"
                        onClick={() =>
                          updateTechs(
                            techs.filter((_, itemIndex) => itemIndex !== techIndex)
                          )
                        }
                      />
                    )}
                  </div>
                </StepToken>
              </React.Fragment>
            ))}
            {techs.length < 2 && (
              <StepTokenButton onClick={() => updateTechs([...techs, ""])}>
                +
              </StepTokenButton>
            )}
          </SentenceContainer>
        );
      }
      case "ageUp":
        return (
          <SentenceContainer>
            <StepActionLabel text="Research" />
            <StepSelect
              value={step.age}
              options={AGE_OPTIONS}
              currentLabel={getAgeLabel(step.age)}
              onChange={(age) => updateStep({ ...step, age })}
              className="w-32"
            />
          </SentenceContainer>
        );
      case "newAge":
        return (
          <SentenceContainer>
            <StepSelect
              value={step.age}
              options={AGE_OPTIONS}
              currentLabel={getAgeLabel(step.age)}
              onChange={(age) => updateStep({ ...step, age })}
              className="w-32"
            />
            <StepActionLabel text="Reached" />
          </SentenceContainer>
        );
      case "build": {
        const buildings = step.buildings || [];
        const unusedBuildingType = getUnusedBuildingType(buildings);
        const updateBuildings = (nextBuildings: Building[]) =>
          updateStep({ ...step, buildings: nextBuildings });

        return (
          <SentenceContainer>
            <StepActionLabel text="Build" />
            {buildings.map((building, buildingIndex) => (
              <React.Fragment key={buildingIndex}>
                {buildingIndex > 0 && <ConnectorToken>&</ConnectorToken>}
                <BuildingToken
                  buildings={buildings}
                  buildingIndex={buildingIndex}
                  types={ALL_BUILDING_TYPES.filter((type) =>
                    isBuildingAllowed(type, civilization)
                  )}
                  isTypeAllowed={(type) => isBuildingAllowed(type, civilization)}
                  onChange={updateBuildings}
                  isRemovable={buildings.length > 1}
                />
              </React.Fragment>
            ))}
            {buildings.length < 2 && unusedBuildingType && (
              <StepTokenButton
                onClick={() =>
                  updateBuildings([
                    ...buildings,
                    { type: unusedBuildingType, count: 1 },
                  ])
                }
              >
                +
              </StepTokenButton>
            )}
          </SentenceContainer>
        );
      }
      case "custom":
        return (
          <SentenceContainer>
            <StepToken>
              <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                CUSTOM INSTRUCTION:
              </span>
            </StepToken>
            <input
              type="text"
              value={step.text || ""}
              onChange={(e) => updateStep({ ...step, text: e.target.value })}
              className={`${sentenceInputClass} flex-1 w-full min-w-[24rem] max-w-2xl`}
            />
          </SentenceContainer>
        );
      case "trade":
        return (
          <SentenceContainer>
            <StepToken>
              <StepSelect
                value={step.action}
                options={GAME_CONSTANTS.tradeActions.map(({ value }) => ({
                  value,
                  label: getTradeActionLabel(value),
                }))}
                onChange={(action) =>
                  updateStep({ ...step, action: action === "buy" ? "buy" : "sell" })
                }
                className="w-32"
              />
            </StepToken>
            <StepToken>
              <CountSelect
                count={step.count || 100}
                options={TRADE_COUNT_OPTIONS}
                onChange={(count) => updateStep({ ...step, count })}
                className="w-16"
              />
            </StepToken>
            <StepToken>
              <StepSelect
                value={step.resource || "food"}
                options={["food", "wood", "stone"].map((resource) => ({
                  value: resource,
                  label: getResourceLabel(resource),
                }))}
                currentLabel={getResourceLabel(step.resource || "food")}
                onChange={(resource) => updateStep({ ...step, resource })}
                className="w-32"
              />
            </StepToken>
          </SentenceContainer>
        );
      case "trainUnit":
        return (
          <SentenceContainer>
            <StepActionLabel text="Train" />
            <StepToken>
              <div className="flex items-center gap-2">
                {!SINGLE_UNIT_ONLY_UNITS.has(step.unit) && (
                  <StepSelect
                    value={String(step.count || 1)}
                    options={toSelectOptions(COUNT_OPTIONS_WITH_INFINITY)}
                    onChange={(count) =>
                      updateStep({
                        ...step,
                        count: count === "∞" ? count : Number(count) || 1,
                      })
                    }
                    className="w-10"
                  />
                )}
                <StepSelect
                  value={step.unit || ""}
                  options={UNIT_OPTIONS}
                  currentLabel={getUnitLabel(step.unit || "")}
                  onChange={(unit) =>
                    updateStep({
                      ...step,
                      unit,
                      count: SINGLE_UNIT_ONLY_UNITS.has(unit) ? 1 : step.count,
                    })
                  }
                  className="w-32"
                />
              </div>
            </StepToken>
          </SentenceContainer>
        );
      case "decision":
        return (
          <SentenceContainer>
            <StepToken>
              <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                DECISION:
              </span>
            </StepToken>
            <input
              type="text"
              value={step.text || ""}
              ref={decisionInputRef}
              onChange={(e) => {
                const { selectionStart, value } = e.target;
                decisionCaretPositionRef.current =
                  selectionStart ?? value.length;
                onUpdate(
                  index,
                  { ...step, text: value },
                  { skipResourceRecalculation: true }
                );
              }}
              onFocus={(e) => {
                const { selectionStart, value } = e.currentTarget;
                decisionCaretPositionRef.current =
                  selectionStart ?? value.length;
                onDecisionFocusChange(index);
              }}
              onBlur={() => {
                decisionCaretPositionRef.current = null;
                onDecisionFocusChange(null);
              }}
              onSelect={(e) => {
                const { selectionStart, value } = e.currentTarget;
                decisionCaretPositionRef.current =
                  selectionStart ?? value.length;
              }}
              className={`${sentenceInputClass} flex-1 w-full min-w-[24rem] max-w-2xl`}
            />
          </SentenceContainer>
        );
      case "collectGold":
        return (
          <StepSelect
            value={step.task || ""}
            options={[
              { value: "", label: "Select task..." },
              ...COLLECT_GOLD_VARIANT_OPTIONS,
            ]}
            currentLabel={convertTaskToReadableText(step.task || "")}
            onChange={(task) => {
              const metadata = task
                ? COLLECT_GOLD_TASK_METADATA[task as CollectGoldVariant]
                : undefined;
              updateStep({
                ...step,
                task,
                count:
                  metadata && "count" in metadata ? metadata.count : step.count,
              });
            }}
            className="w-56"
          />
        );
      default:
        return null;
    }
  };

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const isDragDisabled = totalSteps <= 1;
  const isDragging = draggingIndex === index;

  const handleDragStart = (event: React.DragEvent<HTMLButtonElement>) => {
    if (isDragDisabled) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", "step");
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const offsetX = Math.min(
        rect.width,
        Math.max(0, event.clientX - rect.left)
      );
      const offsetY = Math.min(
        rect.height,
        Math.max(0, event.clientY - rect.top)
      );
      event.dataTransfer.setDragImage(containerRef.current, offsetX, offsetY);
    }
    onDragStart(index);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (draggingIndex === null || draggingIndex === index) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const isAfter = event.clientY > rect.top + rect.height / 2;
    const targetIndex = isAfter ? index + 1 : index;
    onReorder(draggingIndex, targetIndex);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (draggingIndex === null) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const isAfter = event.clientY > rect.top + rect.height / 2;
    const targetIndex = isAfter ? index + 1 : index;
    onReorder(draggingIndex, targetIndex);
    onDragEnd();
  };

  return (
    <div
      ref={containerRef}
      className={`flex items-center gap-2 rounded-default transition-shadow ${
        isDragging ? "opacity-60 shadow-hover" : ""
      }`}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <span className="w-10 shrink-0 text-right text-xs font-semibold uppercase tracking-wide text-foreground/40">
        #{index + 1}
      </span>
      <div className="bg-muted rounded-default p-3 flex items-center gap-0 flex-1 min-h-16">
        {renderSentence()}
      </div>
      <label className="flex items-center gap-1 cursor-pointer text-sm text-foreground hover:text-primary transition-colors whitespace-nowrap">
        <input
          type="checkbox"
          checked={step.optional || false}
          onChange={(e) => {
            onUpdate(index, {
              ...step,
              optional: e.target.checked || undefined,
            });
          }}
          className="cursor-pointer"
        />
        <span>Optional</span>
      </label>
      <div className="flex flex-col gap-0">
        <button
          className="inline-flex h-10 w-8 items-center justify-center rounded-default dark:bg-muted dark:enabled:hover:bg-interactive-hover text-foreground/70 transition-colors hover:text-primary disabled:text-foreground/40 disabled:cursor-not-allowed cursor-grab active:cursor-grabbing"
          type="button"
          aria-label="Drag to reorder step"
          title="Drag to reorder"
          draggable={!isDragDisabled}
          onDragStart={handleDragStart}
          onDragEnd={onDragEnd}
          disabled={isDragDisabled}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="h-4 w-4 fill-current"
          >
            <circle cx="6" cy="4" r="1.5" />
            <circle cx="14" cy="4" r="1.5" />
            <circle cx="6" cy="10" r="1.5" />
            <circle cx="14" cy="10" r="1.5" />
            <circle cx="6" cy="16" r="1.5" />
            <circle cx="14" cy="16" r="1.5" />
          </svg>
        </button>
        <button
          type="button"
          className="text-sm text-cancel hover:text-cancel/80 transition-colors cursor-pointer rounded-default dark:bg-muted dark:hover:bg-interactive-hover"
          onClick={() => onDelete(index)}
          aria-label="Delete step"
        >
          ✕
        </button>
      </div>
    </div>
  );
}, (prevProps, nextProps) => {
  // Custom comparison function for React.memo
  // Only re-render if these specific props change
  return (
    JSON.stringify(prevProps.step) === JSON.stringify(nextProps.step) &&
    prevProps.index === nextProps.index &&
    prevProps.totalSteps === nextProps.totalSteps &&
    prevProps.focusedDecisionIndex === nextProps.focusedDecisionIndex &&
    prevProps.onUpdate === nextProps.onUpdate &&
    prevProps.onDelete === nextProps.onDelete &&
    prevProps.onReorder === nextProps.onReorder &&
    prevProps.draggingIndex === nextProps.draggingIndex &&
    prevProps.onDragStart === nextProps.onDragStart &&
    prevProps.onDragEnd === nextProps.onDragEnd &&
    prevProps.onDecisionFocusChange === nextProps.onDecisionFocusChange
  );
});

function useGroupedStepElements(
  selectedBuild: Build | null,
  updateStep: (build: Build, stepIndex: number, step: BuildOrderStep, options?: BuildUpdateOptions) => void,
  deleteStep: (build: Build, stepIndex: number) => void,
  moveStep: (fromIndex: number, toIndex: number) => void,
  draggingIndex: number | null,
  handleDragStart: (index: number) => void,
  handleDragEnd: () => void,
  focusedDecisionIndex: number | null,
  handleDecisionFocusChange: (index: number | null) => void
) {
  const handleStepUpdate = React.useCallback(
    (stepIndex: number, updatedStep: BuildOrderStep, stepOptions?: BuildUpdateOptions) => {
      if (!selectedBuild) return;
      updateStep(selectedBuild, stepIndex, updatedStep, stepOptions);
    },
    [selectedBuild, updateStep]
  );

  const handleStepDelete = React.useCallback(
    (stepIndex: number) => {
      if (!selectedBuild) return;
      deleteStep(selectedBuild, stepIndex);
    },
    [selectedBuild, deleteStep]
  );

  const steps = selectedBuild?.build;
  const civilization = selectedBuild?.civilization;

  return React.useMemo(() => {
    if (!steps) return [];

    const totalSteps = steps.length;
    const groupedElements: React.ReactNode[] = [];

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];

      if (step.type === "decision") {
        const branchSteps: { step: BuildOrderStep; index: number }[] = [];
        let j = i + 1;

        while (j < steps.length && steps[j].type !== "decision") {
          branchSteps.push({ step: steps[j], index: j });
          j++;
        }

        groupedElements.push(
          <div
            key={`decision-group-${i}`}
            className="rounded-default bg-primary/10 py-2 space-y-4"
          >
            <StepEditor
              step={step}
              index={i}
              totalSteps={totalSteps}
              civilization={civilization}
              onUpdate={handleStepUpdate}
              onDelete={handleStepDelete}
              onReorder={moveStep}
              draggingIndex={draggingIndex}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              focusedDecisionIndex={focusedDecisionIndex}
              onDecisionFocusChange={handleDecisionFocusChange}
            />

            {branchSteps.length > 0 && (
              <div className="ml-6 border-l-2 border-foreground pl-4 space-y-4">
                {branchSteps.map(({ step: branchStep, index: branchIndex }) => (
                  <div
                    key={`decision-child-${branchIndex}`}
                    className="relative pl-4"
                  >
                    <span className="pointer-events-none absolute left-0 top-1/2 h-px w-4 -translate-y-1/2 bg-primary/40" />
                    <div className="rounded-default">
                      <StepEditor
                        step={branchStep}
                        index={branchIndex}
                        totalSteps={totalSteps}
                        civilization={civilization}
                        onUpdate={handleStepUpdate}
                        onDelete={handleStepDelete}
                        onReorder={moveStep}
                        draggingIndex={draggingIndex}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        focusedDecisionIndex={focusedDecisionIndex}
                        onDecisionFocusChange={handleDecisionFocusChange}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

        i = j - 1;
      } else {
        groupedElements.push(
          <div key={`step-${i}`} className="rounded-default">
            <StepEditor
              step={step}
              index={i}
              totalSteps={totalSteps}
              civilization={civilization}
              onUpdate={handleStepUpdate}
              onDelete={handleStepDelete}
              onReorder={moveStep}
              draggingIndex={draggingIndex}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              focusedDecisionIndex={focusedDecisionIndex}
              onDecisionFocusChange={handleDecisionFocusChange}
            />
          </div>
        );
      }
    }

    return groupedElements;
  }, [
    steps,
    civilization,
    handleStepUpdate,
    handleStepDelete,
    moveStep,
    draggingIndex,
    handleDragStart,
    handleDragEnd,
    focusedDecisionIndex,
    handleDecisionFocusChange,
  ]);
}

interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

function toSelectOptions(values: readonly string[]): SelectOption[] {
  return values.map((value) => ({ value, label: value }));
}

// Older builds contain values that can't be picked anymore. These are listed as
// well, so they stay visible and only change when the author picks another one.
function StepSelect({
  value,
  options,
  currentLabel = value,
  onChange,
  className,
}: {
  value: string;
  options: SelectOption[];
  currentLabel?: string;
  onChange: (value: string) => void;
  className: string;
}) {
  const isListed = options.some((option) => option.value === value);

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${sentenceInputClass} ${className}`}
    >
      {!isListed && <option value={value}>{currentLabel}</option>}
      {options.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.disabled}
        >
          {option.label}
        </option>
      ))}
    </select>
  );
}

function CountSelect({
  count,
  options = COUNT_OPTIONS,
  onChange,
  className = "w-8",
}: {
  count: number | undefined;
  options?: readonly string[];
  onChange: (count: number) => void;
  className?: string;
}) {
  return (
    <StepSelect
      value={String(count || 1)}
      options={toSelectOptions(options)}
      onChange={(value) => onChange(Number(value) || 1)}
      className={className}
    />
  );
}

function TaskSelect({
  task,
  onChange,
}: {
  task: string;
  onChange: (task: string) => void;
}) {
  return (
    <StepSelect
      value={normalizeVillagerTaskValue(task)}
      options={SORTED_NEW_VILLAGER_TASKS.map((value) => ({
        value,
        label: convertTaskToReadableText(value),
      }))}
      currentLabel={task ? convertTaskToReadableText(task) : "Select task..."}
      onChange={onChange}
      className="w-32"
    />
  );
}

function BuildingToken({
  buildings,
  buildingIndex,
  types,
  isTypeAllowed,
  onChange,
  isRemovable,
}: {
  buildings: Building[];
  buildingIndex: number;
  types: readonly string[];
  isTypeAllowed: (type: string) => boolean;
  onChange: (buildings: Building[]) => void;
  isRemovable: boolean;
}) {
  const building = buildings[buildingIndex];
  const getLabel = (type: string) =>
    `${getBuildingLabel(type)}${isTypeAllowed(type) ? "" : " (Unavailable)"}`;
  const isUsedByAnother = (type: string) =>
    buildings.some((item, index) => index !== buildingIndex && item.type === type);
  const updateBuilding = (changes: Partial<Building>) =>
    onChange(
      buildings.map((item, index) =>
        index === buildingIndex ? { ...item, ...changes } : item
      )
    );

  return (
    <StepToken>
      <div className="flex items-center gap-2">
        <CountSelect
          count={building.count}
          onChange={(count) => updateBuilding({ count })}
        />
        <div className="relative">
          <StepSelect
            value={building.type}
            options={types.map((type) => ({
              value: type,
              label: getLabel(type),
              disabled: !isTypeAllowed(type) || isUsedByAnother(type),
            }))}
            currentLabel={getLabel(building.type)}
            onChange={(type) => updateBuilding({ type })}
            className="w-32 pr-6"
          />
          {isRemovable && (
            <RemoveButton
              label="Remove structure"
              onClick={() =>
                onChange(buildings.filter((_, index) => index !== buildingIndex))
              }
            />
          )}
        </div>
      </div>
    </StepToken>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="absolute -top-2 -right-2 text-xs text-foreground hover:text-cancel cursor-pointer rounded-default dark:bg-muted dark:hover:bg-interactive-hover"
      aria-label={label}
    >
      ×
    </button>
  );
}

function StepWord({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-xs font-semibold uppercase tracking-wide text-foreground whitespace-nowrap">
      {children}
    </span>
  );
}

import { BuildOrderStep } from "@/types/buildFormat";
import { AgeSection } from "@/lib/ageSections";
import { getCollectGoldTaskMetadata } from "@/lib/collectGoldTasks";
import { FarmChanges } from "@/lib/stepCounts";
import {
  createMomentItems,
  EventDraft,
  getMinSectionEnd,
  placeEvents,
  TimelineEvent,
} from "@/lib/timelineEvents";
import { StepTime, TownCenterResearch } from "@/lib/uptime";

// The timeline is a grid. Five cells are the 25 seconds of training a villager.
const CELL_SECONDS = 5;
const MIN_BLOCK_CELLS = 5;
const MIN_OPTIONAL_BLOCK_CELLS = 6; // Enough room for its caption
const MIN_SECTION_CELLS = 12; // Enough room for the icons of the age

/** New villagers. Training the first ones can start later than the block. */
export interface VillagerBlock {
  type: "villagers";
  step: BuildOrderStep;
  stepIndex: number;
  task: string;
  count: number;
  lastVillager: number;
  trainedCount: number; // Without the villagers that are there from the start
  trainingCell: number;
  startCell: number;
  cells: number;
}

/** A technology or age that keeps the Town Center from training villagers. */
export interface ResearchBlock {
  type: "research";
  step: BuildOrderStep;
  stepIndex: number;
  name: string;
  startCell: number;
  cells: number;
}

export type TownCenterBlock = VillagerBlock | ResearchBlock;

/** The time after the last block, when the Town Center keeps training villagers. */
export interface OpenEnd {
  startCell: number;
  firstVillager: number;
}

export interface TimelineSection {
  section: AgeSection;
  startCell: number;
  cells: number;
  items: (TownCenterBlock | TimelineEvent)[]; // In the order they happen
}

export interface Timeline {
  sections: TimelineSection[];
  openEnd?: OpenEnd; // Not if the last block ends with the timeline
  minutes: { minute: number; cell: number }[];
  cells: number;
  rows: number; // Of the events
  endTime: number; // In seconds
}

/** An advance that is still running when the build splits into alternatives. */
export interface OngoingAdvance extends TownCenterResearch {
  step: BuildOrderStep;
}

interface TimelineSettings {
  sections: AgeSection[];
  timesByStep: Map<BuildOrderStep, StepTime>;
  farmChangesByStep: Map<BuildOrderStep, FarmChanges>;
  startingVillagers: number;
  startTime: number;
  splitTime?: number; // Cuts off research if the alternatives continue an advance
  ongoingAdvance?: OngoingAdvance; // Continued from the shared steps
}

/**
 * Places everything the Town Center does in one row, as wide as it takes.
 * All other steps are events below it, at the moment they happen.
 */
export function createTimeline({
  sections: allSections,
  timesByStep,
  farmChangesByStep,
  startingVillagers,
  startTime,
  splitTime = Infinity,
  ongoingAdvance,
}: TimelineSettings): Timeline {
  const sections = moveLateSteps(allSections, timesByStep);
  const steps = sections.flatMap((section) => section.steps);
  const blocks: TownCenterBlock[] = [];
  const drafts: EventDraft[] = [];
  const sectionCells: number[] = [0];
  const remainingAdvance = ongoingAdvance && {
    ...ongoingAdvance,
    startedAt: startTime,
  };
  const activities = getActivities(sections, timesByStep);
  if (remainingAdvance) {
    activities.unshift({
      ...remainingAdvance,
      sectionIndex: 0,
      research: remainingAdvance,
    });
  }
  const uptimes = sections.flatMap(({ nextUptime }) => nextUptime ?? []);
  const parallelResearch = getParallelResearch(activities, uptimes, startTime);
  // The shared steps already show an advance that is still running
  let remainingResearch = parallelResearch.filter(
    ({ research }) => research !== remainingAdvance
  );
  const lastEventTime = Math.max(
    startTime,
    ...remainingResearch.map(({ startedAt }) => startedAt)
  );
  const scale = createTimeScale(startTime);

  function addStep(
    step: BuildOrderStep,
    startCell: number,
    sectionIndex: number,
    stepIndex = steps.indexOf(step)
  ) {
    if (isUnlimitedUnit(step)) {
      drafts.push({
        type: "unlimitedUnit",
        step,
        startCell,
        sectionIndex,
        stepIndex,
      });
      return;
    }

    const items = createMomentItems(step, farmChangesByStep.get(step));
    const moment = drafts.find(
      (draft) =>
        draft.type === "moment" &&
        draft.startCell === startCell &&
        draft.sectionIndex === sectionIndex
    );
    if (moment?.type === "moment") {
      moment.items.push(...items);
    } else {
      drafts.push({
        type: "moment",
        items,
        startCell,
        sectionIndex,
        stepIndex,
      });
    }
  }

  function isParallel(townCenterResearch: TownCenterResearch): boolean {
    return parallelResearch.some(
      ({ research }) => research === townCenterResearch
    );
  }

  /** Places it in the age in which it starts, not the one of its step. */
  function addParallelResearch(sectionIndex: number, endTime: number) {
    const isInSection = (item: ResearchActivity) =>
      item.startedAt < endTime ||
      (item.startedAt === endTime && item.sectionIndex <= sectionIndex);

    for (const item of remainingResearch.filter(isInSection)) {
      const { step, startedAt, research } = item;
      addStep(
        step.type === "research" ? { ...step, tech: [research.name] } : step,
        Math.max(scale.getCell(startedAt), sectionCells[sectionIndex]),
        sectionIndex,
        steps.indexOf(step)
      );
    }
    remainingResearch = remainingResearch.filter((item) => !isInSection(item));
  }

  /** Stretches an age that is too short for its icon or for its events. */
  function endSection(sectionIndex: number, time: number): number {
    addParallelResearch(sectionIndex, Math.max(time, scale.endTime));
    const sectionCell = sectionCells[sectionIndex];
    const sectionDrafts = drafts.filter(
      (draft) => draft.sectionIndex === sectionIndex
    );
    const lastBlock = blocks.findLast(({ startCell }) => startCell >= sectionCell);
    const timeCell = scale.getCell(Math.max(time, scale.endTime));
    const minEndCell = getMinSectionEnd(sectionDrafts, sectionCell, timeCell);
    scale.extendTo(time, Math.max(sectionCell + MIN_SECTION_CELLS, minEndCell));
    const endCell = scale.getCell(scale.endTime);

    if (lastBlock && lastBlock.startCell + lastBlock.cells === timeCell) {
      lastBlock.cells = endCell - lastBlock.startCell;
    }
    // Without a known duration, events stay at the start of the age
    if (timeCell > sectionCell) {
      for (const draft of sectionDrafts) {
        if (draft.startCell === timeCell) draft.startCell = endCell;
      }
    }
    return endCell;
  }

  function addVillagers(
    step: BuildOrderStep,
    { task, count }: NewVillagers,
    time: StepTime,
    sectionIndex: number
  ) {
    const lastVillager = countVillagers(step);
    const trainedCount = Math.min(
      Math.max(lastVillager - startingVillagers, 0),
      count
    );
    // The first villagers don't wait for the Town Center
    const startedAt = trainedCount < count ? scale.endTime : time.startedAt;
    const trainingCell = scale.getCell(Math.max(time.startedAt, scale.endTime));
    const block = scale.addBlock(
      startedAt,
      time.finishedAt,
      step.optional ? MIN_OPTIONAL_BLOCK_CELLS : MIN_BLOCK_CELLS
    );

    blocks.push({
      type: "villagers",
      step,
      stepIndex: steps.indexOf(step),
      task,
      count,
      lastVillager,
      trainedCount,
      trainingCell,
      ...block,
    });
    if (hasStepsBelowVillagers(step)) addStep(step, block.startCell, sectionIndex);
  }

  function addResearch(step: BuildOrderStep, research: TownCenterResearch) {
    blocks.push({
      type: "research",
      step,
      stepIndex: steps.indexOf(step),
      name: research.name,
      ...scale.addBlock(
        Math.min(research.startedAt, splitTime),
        Math.min(research.finishedAt, splitTime)
      ),
    });
  }

  if (remainingAdvance && !isParallel(remainingAdvance)) {
    addResearch(remainingAdvance.step, remainingAdvance);
  }

  // A stretched age has several cells for the same time, its uptime is the first
  function getMinuteCell(minute: number): number {
    const time = minute * 60;
    const sectionIndex = sections.findIndex(
      ({ uptime }) => uptime !== undefined && Math.abs(uptime - time) < 1
    );
    return sectionCells[sectionIndex] ?? scale.getCell(time);
  }

  // Research that has to wait until the next age is reached
  let lateResearch: { step: BuildOrderStep; research: TownCenterResearch }[] = [];

  sections.forEach((section, sectionIndex) => {
    const sectionCell = sectionCells[sectionIndex];
    const isLastSection = sectionIndex === sections.length - 1;
    const sectionEndTime = isLastSection
      ? Infinity
      : section.nextUptime ?? Infinity;
    let nextSectionCell: number | undefined;

    lateResearch.forEach(({ step, research }) => addResearch(step, research));
    lateResearch = [];

    for (const step of section.steps) {
      const time = timesByStep.get(step);
      if (!time) continue;

      const newVillagers = getNewVillagers(step);
      if (newVillagers) {
        addVillagers(step, newVillagers, time, sectionIndex);
        continue;
      }

      // An age ends when clicking up, so the advance is part of the next section
      let stepSectionIndex = sectionIndex;
      let firstCell = sectionCell;
      if (step.type === "ageUp") {
        nextSectionCell = endSection(sectionIndex, time.finishedAt);
        firstCell = nextSectionCell;
        stepSectionIndex = Math.min(sectionIndex + 1, sections.length - 1);
      }

      const cell = Math.max(scale.getCell(time.startedAt), firstCell);
      const townCenterTechs = time.townCenterResearch.map(({ name }) => name);

      if (step.type === "research") {
        const otherTechs = (step.tech ?? []).filter(
          (tech) => !townCenterTechs.includes(tech)
        );
        if (otherTechs.length > 0) {
          addStep(
            { ...step, tech: otherTechs },
            cell,
            sectionIndex,
            steps.indexOf(step)
          );
        }
      } else if (townCenterTechs.length === 0) {
        addStep(step, cell, stepSectionIndex);
      }

      for (const research of time.townCenterResearch) {
        if (isParallel(research)) continue;
        if (research.startedAt >= sectionEndTime) {
          lateResearch.push({ step, research });
        } else {
          addResearch(step, research);
        }
      }
    }

    // An advance ends when the next age is reached, if that time is known
    if (section.isTransition && !isLastSection) {
      nextSectionCell = endSection(
        sectionIndex,
        section.nextUptime ?? scale.endTime
      );
    }
    sectionCells.push(nextSectionCell ?? scale.getCell(scale.endTime));
  });

  addParallelResearch(sections.length - 1, Infinity);
  const endCell = Math.max(
    scale.getCell(scale.endTime),
    (sectionCells[sections.length - 1] ?? 0) + MIN_SECTION_CELLS
  );
  const { events, cells, rows } = placeEvents(
    drafts,
    sectionCells.slice(0, sections.length),
    endCell
  );

  return {
    sections: sections.map((section, index) => {
      const startCell = sectionCells[index];
      const isLastSection = index === sections.length - 1;
      const nextCell = isLastSection ? cells : sectionCells[index + 1];
      return {
        section,
        startCell,
        cells: nextCell - startCell,
        items: [
          ...blocks.filter(
            (block) => block.startCell >= startCell && block.startCell < nextCell
          ),
          ...events.filter((event) => event.sectionIndex === index),
        ].sort(
          (a, b) => a.startCell - b.startCell || a.stepIndex - b.stepIndex
        ),
      };
    }),
    openEnd: getOpenEnd(blocks, steps, cells),
    minutes: getMinutes(
      startTime,
      Math.max(scale.endTime, lastEventTime)
    ).map((minute) => ({
      minute,
      cell: getMinuteCell(minute),
    })),
    cells,
    rows,
    endTime: scale.endTime,
  };
}

/** Steps that can only start when the next age is reached are part of it. */
function moveLateSteps(
  sections: AgeSection[],
  timesByStep: Map<BuildOrderStep, StepTime>
): AgeSection[] {
  let lateSteps: BuildOrderStep[] = [];

  return sections.map((section, index) => {
    const steps = [...lateSteps, ...section.steps];
    lateSteps = [];

    const { nextUptime } = section;
    const isLastSection = index === sections.length - 1;
    if (nextUptime === undefined || isLastSection) return { ...section, steps };

    const lateIndex = steps.findIndex((step) => {
      const time = timesByStep.get(step);
      return time !== undefined && time.startedAt >= nextUptime;
    });
    if (lateIndex >= 0) lateSteps = steps.splice(lateIndex);
    return { ...section, steps };
  });
}

/** Something that keeps a Town Center busy. */
interface Activity {
  step: BuildOrderStep;
  sectionIndex: number;
  startedAt: number;
  finishedAt: number;
  research?: TownCenterResearch; // Not for new villagers
}

interface ResearchActivity extends Activity {
  research: TownCenterResearch;
}

function getActivities(
  sections: AgeSection[],
  timesByStep: Map<BuildOrderStep, StepTime>
): Activity[] {
  return sections.flatMap((section, sectionIndex) =>
    section.steps.flatMap((step): Activity[] => {
      const time = timesByStep.get(step);
      if (!time) return [];
      if (getNewVillagers(step)) {
        const { startedAt, finishedAt } = time;
        return [{ step, sectionIndex, startedAt, finishedAt }];
      }
      return time.townCenterResearch.map((research) => ({
        step,
        // The advance is part of the next section
        sectionIndex: step.type === "ageUp" ? sectionIndex + 1 : sectionIndex,
        startedAt: research.startedAt,
        finishedAt: research.finishedAt,
        research,
      }));
    })
  );
}

/**
 * With several Town Centers, others can train villagers or research meanwhile.
 * Such research has no room in the Town Center row, so it is shown below. This
 * includes research that is still running when another one reaches the next age.
 */
function getParallelResearch(
  activities: Activity[],
  uptimes: number[],
  startTime: number
): ResearchActivity[] {
  let rowEndTime = startTime;

  return activities.filter((activity, index): activity is ResearchActivity => {
    const { research, startedAt, finishedAt } = activity;
    const isParallel =
      research !== undefined &&
      (startedAt < rowEndTime - 1 ||
        uptimes.some((time) => startedAt < time && finishedAt > time + 1) ||
        activities
          .slice(index + 1)
          .some((later) => later.startedAt < finishedAt - 1));
    if (!isParallel) rowEndTime = Math.max(rowEndTime, finishedAt);
    return isParallel;
  });
}

function getOpenEnd(
  blocks: TownCenterBlock[],
  steps: BuildOrderStep[],
  timelineCells: number
): OpenEnd | undefined {
  const lastBlock = blocks.at(-1);
  const lastStep = steps.at(-1);
  const startCell = lastBlock ? lastBlock.startCell + lastBlock.cells : 0;
  if (!lastStep || startCell >= timelineCells) return undefined;

  const lastVillagers = blocks.findLast((block) => block.type === "villagers");
  const lastVillager = lastVillagers?.lastVillager ?? countVillagers(lastStep);
  // Some builds only describe their steps in text, without villagers
  if (lastVillager === 0) return undefined;
  return { startCell, firstVillager: lastVillager + 1 };
}

/** Turns times into cells. Short blocks are stretched and move later cells. */
function createTimeScale(startTime: number) {
  const shifts = [{ time: startTime, cells: -toCells(startTime) }];
  let endTime = startTime;

  function getCell(time: number): number {
    const shift = shifts.findLast((item) => item.time <= time) ?? shifts[0];
    return Math.max(toCells(time) + shift.cells, 0);
  }

  /** Makes sure that the time is at least at this cell. */
  function extendTo(time: number, minCell: number) {
    endTime = Math.max(endTime, time);
    const missingCells = minCell - getCell(endTime);
    if (missingCells > 0) {
      shifts.push({
        time: endTime,
        cells: shifts[shifts.length - 1].cells + missingCells,
      });
    }
  }

  function addBlock(
    startedAt: number,
    finishedAt: number,
    minCells = MIN_BLOCK_CELLS
  ) {
    const startCell = getCell(Math.max(startedAt, endTime));
    extendTo(finishedAt, startCell + minCells);
    return { startCell, cells: getCell(endTime) - startCell };
  }

  return {
    getCell,
    extendTo,
    addBlock,
    get endTime() {
      return endTime;
    },
  };
}

function getMinutes(startTime: number, endTime: number): number[] {
  // Without villagers, no time is known
  if (endTime === 0) return [];

  const firstMinute = Math.ceil(startTime / 60);
  const lastMinute = Math.floor(endTime / 60);
  return Array.from(
    { length: Math.max(0, lastMinute - firstMinute + 1) },
    (_, index) => firstMinute + index
  );
}

export function countVillagers({ resources }: BuildOrderStep): number {
  const { food, wood, gold, stone, build } = resources;
  return food + wood + gold + stone + build;
}

interface NewVillagers {
  task: string;
  count: number;
}

export function getNewVillagers(step: BuildOrderStep): NewVillagers | undefined {
  if (step.type === "newVillagers") {
    return { task: step.task, count: step.count };
  }
  if (step.type === "collectGold") {
    const metadata = getCollectGoldTaskMetadata(step.task);
    if (metadata?.subType === "newVillagers") {
      return { task: "gold", count: metadata.count };
    }
  }
  return undefined;
}

function hasStepsBelowVillagers(step: BuildOrderStep): boolean {
  if (step.type === "newVillagers") {
    return (step.buildings ?? []).length > 0;
  }
  return true;
}

function isUnlimitedUnit(
  step: BuildOrderStep
): step is Extract<BuildOrderStep, { type: "trainUnit" }> {
  return (
    step.type === "trainUnit" &&
    (step.count === "∞" || step.count === "unlimited")
  );
}

function toCells(seconds: number): number {
  return Math.round(seconds / CELL_SECONDS);
}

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
const MIN_SECTION_CELLS = 12; // Enough room for the icons of the age

/** New villagers. Training the first ones can start later than the block. */
export interface VillagerBlock {
  type: "villagers";
  step: BuildOrderStep;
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
  blocks: TownCenterBlock[];
  events: TimelineEvent[];
}

export interface Timeline {
  sections: TimelineSection[];
  openEnd?: OpenEnd; // Not if the last block ends with the timeline
  minutes: { minute: number; cell: number }[];
  cells: number;
  rows: number; // Of the events
  endTime: number; // In seconds
}

interface TimelineSettings {
  sections: AgeSection[];
  timesByStep: Map<BuildOrderStep, StepTime>;
  farmChangesByStep: Map<BuildOrderStep, FarmChanges>;
  startingVillagers: number;
  startTime: number;
}

/**
 * Places everything the Town Center does in one row, as wide as it takes.
 * All other steps are events below it, at the moment they happen.
 */
export function createTimeline({
  sections,
  timesByStep,
  farmChangesByStep,
  startingVillagers,
  startTime,
}: TimelineSettings): Timeline {
  const steps = sections.flatMap((section) => section.steps);
  const blocks: TownCenterBlock[] = [];
  const drafts: EventDraft[] = [];
  const sectionCells: number[] = [0];
  const scale = createTimeScale(startTime);

  function addStep(
    step: BuildOrderStep,
    startCell: number,
    sectionIndex: number,
    techs: string[] = []
  ) {
    if (isUnlimitedUnit(step)) {
      drafts.push({ type: "unlimitedUnit", step, startCell, sectionIndex });
      return;
    }

    const items = createMomentItems(step, techs, farmChangesByStep.get(step));
    const moment = drafts.find(
      (draft) =>
        draft.type === "moment" &&
        draft.startCell === startCell &&
        draft.sectionIndex === sectionIndex
    );
    if (moment?.type === "moment") {
      moment.items.push(...items);
    } else {
      drafts.push({ type: "moment", items, startCell, sectionIndex });
    }
  }

  /** Stretches an age that is too short for its icon or for its events. */
  function endSection(sectionIndex: number, time: number): number {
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
    for (const draft of sectionDrafts) {
      if (draft.startCell === timeCell) draft.startCell = endCell;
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
    const block = scale.addBlock(startedAt, time.finishedAt);

    blocks.push({
      type: "villagers",
      step,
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
      name: research.name,
      ...scale.addBlock(research.startedAt, research.finishedAt),
    });
  }

  // With several Town Centers, others keep training villagers meanwhile
  function isTownCenterBlocked(
    step: BuildOrderStep,
    { finishedAt }: TownCenterResearch
  ): boolean {
    const nextVillagers = steps
      .slice(steps.indexOf(step) + 1)
      .find((nextStep) => getNewVillagers(nextStep));
    const nextTime = nextVillagers && timesByStep.get(nextVillagers);
    return !nextTime || nextTime.startedAt >= finishedAt - 1;
  }

  sections.forEach((section, sectionIndex) => {
    const sectionCell = sectionCells[sectionIndex];
    let nextSectionCell: number | undefined;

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
      const blockingResearch = time.townCenterResearch.filter((research) =>
        isTownCenterBlocked(step, research)
      );
      const blockingNames = blockingResearch.map(({ name }) => name);

      if (step.type === "research") {
        const techs = (step.tech ?? []).filter(
          (tech) => !blockingNames.includes(tech)
        );
        if (techs.length > 0) addStep(step, cell, sectionIndex, techs);
      } else if (blockingResearch.length === 0) {
        addStep(step, cell, stepSectionIndex);
      }
      blockingResearch.forEach((research) => addResearch(step, research));
    }

    // An advance ends when the next age is reached
    if (section.nextUptime !== undefined) {
      nextSectionCell = endSection(sectionIndex, section.nextUptime);
    }
    sectionCells.push(nextSectionCell ?? scale.getCell(scale.endTime));
  });

  const endCell = Math.max(
    scale.getCell(scale.endTime),
    sectionCells[sections.length - 1] + MIN_SECTION_CELLS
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
        blocks: blocks.filter(
          (block) => block.startCell >= startCell && block.startCell < nextCell
        ),
        events: events.filter((event) => event.sectionIndex === index),
      };
    }),
    openEnd: getOpenEnd(blocks, steps, cells),
    minutes: getMinutes(startTime, scale.endTime).map((minute) => ({
      minute,
      cell: scale.getCell(minute * 60),
    })),
    cells,
    rows,
    endTime: scale.endTime,
  };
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

  function addBlock(startedAt: number, finishedAt: number) {
    const startCell = getCell(Math.max(startedAt, endTime));
    extendTo(finishedAt, startCell + MIN_BLOCK_CELLS);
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

function getNewVillagers(step: BuildOrderStep): NewVillagers | undefined {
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

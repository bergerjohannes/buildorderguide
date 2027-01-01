import { BuildOrderStep, Building } from "@/types/buildFormat";
import { FarmChanges, isFarm } from "@/lib/stepCounts";
import {
  getTaskPicture,
  getTechnologyPicture,
  getTimelinePicture,
} from "@/lib/timelinePictures";

// Everything below the Town Center row is placed on a grid of small cells
export const CELL_WIDTH = 8;
export const ROW_HEIGHT = 4;

const MOMENT_PADDING_CELLS = 2;
const MOMENT_PADDING_ROWS = 5;
const MIN_LAST_EVENT_CELLS = 36;
const MIN_UNIT_CELLS = 8;
const MAX_MOMENT_LINES = 3;
const LINE_GAP_ROWS = 2;
const PICTURE_ROWS = 11;
const CAPTION_ROWS = 4;
const CAPTION_CHARACTER_CELLS = 0.7;
const TEXT_LINE_ROWS = 4;
const TEXT_CHARACTER_CELLS = 0.83;
const TEXT_CELLS = 24;
const MIN_TEXT_CELLS = 14;

/** One picture or text. A step with several pictures has several items. */
export interface MomentItem {
  step: BuildOrderStep;
  building?: Building;
  tech?: string;
  captions: string[]; // Only for what the pictures can't show
  text: string; // Without a picture, e.g. custom notes
  isFirstOfStep: boolean;
  cells: number;
  minCells: number; // Texts can be narrower when there is not enough room
}

interface EventPosition {
  startCell: number; // When it happens
  contentCell: number; // Further left if there is not enough room in its age
  cells: number;
  startRow: number;
  rows: number;
}

/** All steps of an age that happen at the same time. */
export interface TimelineMoment extends EventPosition {
  type: "moment";
  sectionIndex: number;
  stepIndex: number; // Of the first step
  items: MomentItem[];
}

type TrainUnitStep = Extract<BuildOrderStep, { type: "trainUnit" }>;

/** A unit that is trained from now on, without a limit. */
export interface UnlimitedUnit extends EventPosition {
  type: "unlimitedUnit";
  sectionIndex: number;
  stepIndex: number;
  step: TrainUnitStep;
}

export type TimelineEvent = TimelineMoment | UnlimitedUnit;

/** An event before it is known how much room it has. */
export type EventDraft = {
  startCell: number;
  sectionIndex: number;
  stepIndex: number;
} & (
  | { type: "moment"; items: MomentItem[] }
  | { type: "unlimitedUnit"; step: TrainUnitStep }
);

export function createMomentItems(
  step: BuildOrderStep,
  farmChanges?: FarmChanges
): MomentItem[] {
  const text = getText(step);
  const optionalCaptions = getOptionalCaptions(step);
  const buildings = getBuildings(step).map((building) => ({
    building,
    captions: optionalCaptions,
    cells: getPictureCells(
      getTimelinePicture("buildings", building.type),
      building.count
    ),
  }));
  const techs = step.type === "research" ? step.tech : [];
  const techItems = (techs ?? []).map((tech) => ({
    tech,
    captions: optionalCaptions,
    cells: getTechnologyPicture(tech) ? 7 : 12,
  }));
  const pictures: Pick<MomentItem, "building" | "tech" | "captions" | "cells">[] =
    [...buildings, ...techItems];
  if (step.type === "moveVillagers" || pictures.length === 0) {
    pictures.unshift({
      captions: getCaptions(step, farmChanges),
      cells: getStepCells(step),
    });
  }

  return pictures.map((picture, index) => {
    const cells = Math.max(
      picture.cells,
      ...picture.captions.map(getCaptionCells)
    );
    return {
      ...picture,
      step,
      text,
      isFirstOfStep: index === 0,
      cells,
      minCells: text ? getMinTextCells(text) : cells,
    };
  });
}

/** Where an age has to end, so that no event reaches into the next one. */
export function getMinSectionEnd(
  drafts: EventDraft[],
  sectionCell: number,
  sectionEnd: number
): number {
  return Math.max(
    sectionEnd,
    ...drafts.map((draft) => {
      if (draft.type === "moment") {
        return getFirstContentCell(draft, drafts, sectionCell) + getMinCells(draft.items);
      }
      return draft.startCell < sectionEnd ? draft.startCell + MIN_UNIT_CELLS : 0;
    })
  );
}

/**
 * Each event hangs on a line from the Town Center row. An event that needs more
 * room than there is before the next one goes below it, so no lines cross.
 */
export function placeEvents(
  drafts: EventDraft[],
  sectionCells: number[],
  endCell: number
): { events: TimelineEvent[]; cells: number; rows: number } {
  const lastSectionIndex = sectionCells.length - 1;
  const moments = drafts.flatMap((draft) => {
    if (draft.type !== "moment") return [];

    const isInLastSection = draft.sectionIndex === lastSectionIndex;
    const nextCells = drafts
      .filter(({ type, startCell }) => type === "moment" && startCell > draft.startCell)
      .map(({ startCell }) => startCell);
    const lastCell = Math.max(endCell, draft.startCell + MIN_LAST_EVENT_CELLS);
    return [
      placeMoment(draft, {
        firstCell: getFirstContentCell(
          draft,
          drafts.filter((other) => other.sectionIndex === draft.sectionIndex),
          sectionCells[draft.sectionIndex]
        ),
        nextCell: Math.min(lastCell, ...nextCells),
        sectionEnd: isInLastSection
          ? Infinity
          : sectionCells[draft.sectionIndex + 1],
      }),
    ];
  });
  const cells = Math.max(
    endCell,
    ...moments.map((moment) => moment.contentCell + moment.cells),
    ...drafts.map(({ type, startCell }) =>
      type === "unlimitedUnit" ? startCell + MIN_LAST_EVENT_CELLS : 0
    )
  );
  const units = drafts.flatMap((draft) =>
    draft.type === "unlimitedUnit"
      ? [
          {
            ...draft,
            contentCell: draft.startCell,
            cells: cells - draft.startCell,
            rows:
              PICTURE_ROWS +
              getOptionalCaptions(draft.step).length * CAPTION_ROWS +
              MOMENT_PADDING_ROWS,
          },
        ]
      : []
  );
  const eventsInOrder = [...units, ...moments].sort(
    (a, b) =>
      a.startCell - b.startCell ||
      a.sectionIndex - b.sectionIndex ||
      a.contentCell - b.contentCell
  );

  const events: TimelineEvent[] = [];
  for (const event of eventsInOrder.reverse()) {
    const rowsInTheWay = events
      .filter((later) => later.contentCell < event.contentCell + event.cells)
      .map((later) => later.startRow + later.rows);
    events.push({ ...event, startRow: Math.max(0, ...rowsInTheWay) });
  }

  return {
    events: events.reverse(),
    cells,
    rows: Math.max(0, ...events.map((event) => event.startRow + event.rows)),
  };
}

function placeMoment(
  draft: Extract<EventDraft, { type: "moment" }>,
  {
    firstCell,
    nextCell,
    sectionEnd,
  }: { firstCell: number; nextCell: number; sectionEnd: number }
) {
  const { items, startCell } = draft;
  const minCells = getMinCells(items);
  const allCells = sumCells(items) + MOMENT_PADDING_CELLS;
  const cellsUntilNext = Math.min(nextCell, sectionEnd) - startCell;
  const wantedCells = Math.max(
    ...items.map((item) => item.cells + MOMENT_PADDING_CELLS),
    Math.ceil(allCells / MAX_MOMENT_LINES)
  );

  let contentCell = startCell;
  let cells: number;
  if (minCells <= cellsUntilNext) {
    cells = Math.min(allCells, cellsUntilNext);
  } else if (minCells <= sectionEnd - startCell) {
    cells = Math.min(wantedCells, sectionEnd - startCell);
  } else {
    cells = Math.min(wantedCells, sectionEnd - firstCell);
    contentCell = sectionEnd - cells;
  }

  const placedItems = items.map((item) => ({
    ...item,
    cells: Math.min(item.cells, cells - MOMENT_PADDING_CELLS),
  }));
  return {
    ...draft,
    items: placedItems,
    contentCell,
    cells,
    rows: getMomentRows(placedItems, cells),
  };
}

// Further left, the content would cover the line of the previous event
function getFirstContentCell(
  draft: EventDraft,
  sectionDrafts: EventDraft[],
  sectionCell: number
): number {
  const earlierCells = sectionDrafts
    .map(({ startCell }) => startCell)
    .filter((startCell) => startCell < draft.startCell);
  return Math.max(sectionCell, ...earlierCells);
}

function getMinCells(items: MomentItem[]): number {
  return Math.max(...items.map((item) => item.minCells)) + MOMENT_PADDING_CELLS;
}

/** Follows how the items wrap, and uses the highest item of each line. */
function getMomentRows(items: MomentItem[], momentCells: number): number {
  const lines: { cells: number; rows: number }[] = [];

  for (const item of items) {
    const line = lines.at(-1);
    const rows = getItemRows(item);
    if (line && line.cells + item.cells <= momentCells - MOMENT_PADDING_CELLS) {
      line.cells += item.cells;
      line.rows = Math.max(line.rows, rows);
    } else {
      lines.push({ cells: item.cells, rows });
    }
  }

  return lines.reduce(
    (total, line) => total + line.rows,
    MOMENT_PADDING_ROWS + (lines.length - 1) * LINE_GAP_ROWS
  );
}

function getItemRows({ text, captions, cells }: MomentItem): number {
  const charactersPerLine = Math.floor((cells - 1.5) / TEXT_CHARACTER_CELLS);
  // One more line, as lines end between words
  const textLines = Math.ceil(text.length / charactersPerLine) + 1;
  return (
    Math.max(PICTURE_ROWS, text ? textLines * TEXT_LINE_ROWS : 0) +
    captions.length * CAPTION_ROWS
  );
}

function sumCells(items: MomentItem[]): number {
  return items.reduce((total, item) => total + item.cells, 0);
}

// Enough room for the pictures and counts, with a gap after them
function getStepCells(step: BuildOrderStep): number {
  switch (step.type) {
    case "moveVillagers":
      return (
        16 +
        (step.count >= 10 ? 1 : 0) +
        (getTaskPicture(step.from) ? 0 : 4) +
        (getTaskPicture(step.to) ? 0 : 4)
      );
    case "trainUnit":
      return getPictureCells(
        getTimelinePicture("units", step.unit),
        Number(step.count)
      );
    case "custom":
    case "collectGold":
      return TEXT_CELLS;
    case "lure":
      return 14;
    case "trade":
      return 8;
    default:
      return 7;
  }
}

function getPictureCells(picture: string | undefined, count: number): number {
  const pictureCells = picture ? 7 : 12;
  if (count >= 10) return pictureCells + 5;
  return pictureCells + (count > 1 ? 4 : 0);
}

function getMinTextCells(text: string): number {
  const cells = Math.ceil(text.length / 4);
  return Math.min(TEXT_CELLS, Math.max(MIN_TEXT_CELLS, cells));
}

function getBuildings(step: BuildOrderStep): Building[] {
  switch (step.type) {
    case "newVillagers":
    case "build":
      return step.buildings ?? [];
    case "moveVillagers":
      // Farms are already shown when villagers are moved to them
      return (step.buildings ?? []).filter(
        (building) => !isFarm(step.to) || building.type !== "farm"
      );
    default:
      return [];
  }
}

function getText(step: BuildOrderStep): string {
  if (step.type === "custom") return step.text;
  return step.type === "collectGold" ? step.task : "";
}

export function getOptionalCaptions(step: BuildOrderStep): string[] {
  return step.optional ? ["Optional"] : [];
}

function getCaptions(step: BuildOrderStep, farmChanges?: FarmChanges): string[] {
  return [
    step.type === "lure" &&
      step.method === "villagers" &&
      `${step.count} Villagers`,
    step.type === "trade" &&
      `${step.action === "sell" ? "Sell" : "Buy"} ${step.count}`,
    step.type === "moveVillagers" &&
      isFarm(step.to) &&
      getFarmCaption(farmChanges),
    ...getOptionalCaptions(step),
  ].filter((caption): caption is string => Boolean(caption));
}

// Enough room to keep a caption on one line, with a gap after it
function getCaptionCells(caption: string): number {
  return Math.ceil(caption.length * CAPTION_CHARACTER_CELLS + 1.4);
}

function getFarmCaption(farmChanges?: FarmChanges): string {
  if (!farmChanges?.reused) return "";
  return farmChanges.seeded
    ? `${farmChanges.reused} on Existing`
    : "Existing Farms";
}

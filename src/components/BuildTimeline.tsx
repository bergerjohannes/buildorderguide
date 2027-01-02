"use client";

import React from "react";
import Image from "next/image";
import AgeSectionIcons, { AgeImage } from "@/components/AgeSectionIcons";
import Arrow from "@/components/Arrow";
import DecisionHeader from "@/components/DecisionHeader";
import { getAgeColorClass } from "@/lib/ageColors";
import {
  AlternativePath,
  groupStepsByAge,
  groupStepsByAlternatives,
} from "@/lib/ageSections";
import {
  countVillagers,
  createTimeline,
  getNewVillagers,
  OngoingAdvance,
  OpenEnd,
  ResearchBlock,
  Timeline,
  TimelineSection,
  VillagerBlock,
} from "@/lib/buildTimeline";
import {
  getAgeLabel,
  getBuildingLabel,
  getTechnologyLabel,
  getUnitLabel,
} from "@/lib/gameConstants";
import { getResourceImagePath } from "@/lib/imageUtils";
import { SINGLE_UNIT_ONLY_UNITS } from "@/lib/specialUnits";
import { FarmChanges, getFarmChangesByStep } from "@/lib/stepCounts";
import { describeBuildStep, formatMoveTaskLabel } from "@/lib/stepDescriptions";
import { taskToResource } from "@/lib/taskUtils";
import {
  CELL_WIDTH,
  getOptionalCaptions,
  MomentItem,
  ROW_HEIGHT,
  TimelineEvent,
  TimelineMoment,
  UnlimitedUnit,
} from "@/lib/timelineEvents";
import {
  getTaskPicture,
  getTechnologyPicture,
  getTimelinePicture,
} from "@/lib/timelinePictures";
import {
  formatUptime,
  getStartingVillagers,
  getTimesByStep,
  getUptimesByStep,
  StepTime,
} from "@/lib/uptime";
import { Build } from "@/types/build";
import { BuildOrderStep, Building } from "@/types/buildFormat";

const MIN_TITLE_CELLS = 23; // Narrower ages only show their icon and uptime
const MIN_NUMBER_CELLS = 3;
const VILLAGER_CELLS = 5;
const OPEN_END_VILLAGERS = 4;

// Room for the color to fade in, title, clock, villager numbers, Town Center
// and a small gap. Events follow.
const GRID_ROWS = "80px 40px 30px 38px 76px 8px";
const BOTTOM_ROW = "16px";
const TITLE_ROW = 2;
const CLOCK_ROW = 3;
const NUMBERS_ROW = 4;
const TOWN_CENTER_ROW = 5;
const FIRST_EVENT_ROW = 7;

interface TimelineData {
  stepIndexes: Map<BuildOrderStep, number>;
  farmChangesByStep: Map<BuildOrderStep, FarmChanges>;
}

interface BuildTimelineProps {
  build: Build;
}

/**
 * Shows all ages on one line. The Town Center row has new villagers and the
 * research that keeps it busy, as wide as it takes. Everything else is below.
 */
export default function BuildTimeline({ build }: BuildTimelineProps) {
  const steps = build.build ?? [];
  const uptimesByStep = getUptimesByStep(steps, build.civilization);
  const timesByStep = getTimesByStep(steps, build.civilization);
  const startingVillagers = getStartingVillagers(build.civilization);
  const data: TimelineData = {
    stepIndexes: new Map(steps.map((step, index) => [step, index])),
    farmChangesByStep: getFarmChangesByStep(steps),
  };
  const paths: AlternativePath[] = steps.some((step) => step.type === "decision")
    ? groupStepsByAlternatives(steps, uptimesByStep)
    : [{ sections: groupStepsByAge(steps, uptimesByStep) }];
  const sharedPath = paths.find((path) => path.decisionText === undefined);
  const sharedSteps = getSharedSteps(steps);
  const lastSharedStep = sharedSteps.at(-1);
  const splitTime =
    (lastSharedStep && timesByStep.get(lastSharedStep)?.finishedAt) ?? 0;
  const hasBranchSections = paths.some(
    (path) => path !== sharedPath && path.sections.length > 0
  );
  const ongoingAdvance = hasBranchSections
    ? getOngoingAdvance(sharedSteps, timesByStep, splitTime)
    : undefined;
  const sharedTimeline =
    sharedPath &&
    createPathTimeline(sharedPath, {
      startTime: 0,
      splitTime: ongoingAdvance?.startedAt,
    });
  const timelines = paths.map((path) =>
    path === sharedPath && sharedTimeline
      ? sharedTimeline
      : createPathTimeline(path, {
          startTime: Math.max(splitTime, sharedTimeline?.endTime ?? 0),
          ongoingAdvance,
        })
  );
  // Centers the widest path. The others start at the same position.
  const maxWidth = Math.max(...timelines.map(({ cells }) => cells)) * CELL_WIDTH;
  const marginLeft = `max(0px, (100cqw - ${maxWidth}px) / 2 - var(--side-space))`;

  function createPathTimeline(
    { sections }: AlternativePath,
    settings: {
      startTime: number;
      splitTime?: number;
      ongoingAdvance?: OngoingAdvance;
    }
  ) {
    return createTimeline({
      sections,
      timesByStep,
      farmChangesByStep: data.farmChangesByStep,
      startingVillagers,
      ...settings,
    });
  }

  return (
    <div className="@container space-y-6 [--side-space:1.5rem] sm:[--side-space:4rem]">
      {paths.map(({ decisionText, sections }, index) => (
        <div key={index} className="space-y-4">
          {decisionText && (
            // The color of the timeline starts to fade in behind the header
            <div
              className={`relative z-10 px-(--side-space) ${
                sections.length > 0 ? "-mb-12" : ""
              }`}
              style={{ marginLeft }}
            >
              <DecisionHeader text={decisionText} />
            </div>
          )}
          {sections.length > 0 && (
            <TimelineStrip
              label={decisionText ?? "Timeline"}
              timeline={timelines[index]}
              // The shared steps continue in the alternatives
              hasOpenEnd={decisionText !== undefined || !hasBranchSections}
              marginLeft={marginLeft}
              data={data}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function TimelineStrip({
  label,
  timeline,
  hasOpenEnd,
  marginLeft,
  data,
}: {
  label: string;
  timeline: Timeline;
  hasOpenEnd: boolean;
  marginLeft: string;
  data: TimelineData;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="relative overflow-x-auto"
    >
      <div className="w-fit min-w-full">
        <div
          className="isolate grid pl-(--side-space)"
          style={{
            marginLeft,
            // The last column is the room in which the timeline fades out
            gridTemplateColumns: `repeat(${timeline.cells}, ${CELL_WIDTH}px) minmax(var(--side-space), 1fr)`,
            gridTemplateRows: getGridRows(timeline.rows),
          }}
        >
          {timeline.sections.map((timelineSection, index) => (
            <Age
              key={index}
              timelineSection={timelineSection}
              data={data}
              isLast={index === timeline.sections.length - 1}
            />
          ))}
          {hasOpenEnd && timeline.openEnd && (
            <OpenTownCenter openEnd={timeline.openEnd} />
          )}
          <Clock minutes={timeline.minutes} />
        </div>
      </div>
    </div>
  );
}

function Clock({ minutes }: { minutes: Timeline["minutes"] }) {
  return (
    <>
      <div
        aria-hidden="true"
        className="self-end border-b border-foreground/15"
        style={{ gridRow: CLOCK_ROW, gridColumn: "1 / -2" }}
      />
      {minutes.map(({ minute, cell }) => {
        const hasLabel = minute % 2 === 0;
        return (
          <div
            key={minute}
            aria-hidden="true"
            className="relative w-0"
            style={{ gridRow: CLOCK_ROW, gridColumn: cell + 1 }}
          >
            <span
              className={`absolute bottom-0 left-0 border-l border-foreground/15 ${
                hasLabel ? "h-2" : "h-1"
              }`}
            />
            {hasLabel && (
              <span
                className={`absolute top-1 left-0 text-xs text-foreground/70 tabular-nums ${
                  cell > 1 ? "-translate-x-1/2" : ""
                }`}
              >
                {minute}:00
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

function Age({
  timelineSection: { section, startCell, cells, items },
  data,
  isLast,
}: {
  timelineSection: TimelineSection;
  data: TimelineData;
  isLast: boolean;
}) {
  const gridColumn = `${startCell + 1} / span ${cells}`;
  const width = cells * CELL_WIDTH;
  const isTitleVisible = !section.isTransition && cells >= MIN_TITLE_CELLS;

  return (
    <section className={`${getAgeColorClass(section.title)} contents`}>
      <div
        aria-hidden="true"
        className="-z-10 flex flex-col"
        style={
          isLast
            ? {
                gridRow: "1 / -1",
                gridColumn: `${startCell + 1} / -1`,
                maxWidth: `calc(${width}px + 30rem)`,
                // Starts earlier if there is little room after the age, so that
                // the color is gone where the scrolling ends
                maskImage: `linear-gradient(to right, black max(0px, min(${width}px, 100% - 10rem)), transparent)`,
              }
            : { gridRow: "1 / -1", gridColumn }
        }
      >
        <div className="h-45 bg-linear-to-b from-transparent via-age/6 to-age/16 dark:via-age/15 dark:to-age/40" />
        <div className="grow bg-linear-to-b from-age/16 from-50% to-transparent dark:from-age/40" />
      </div>

      <div style={{ gridRow: TITLE_ROW, gridColumn }}>
        {/* Stays visible while scrolling through a long age */}
        <div className="sticky left-(--side-space) flex h-10 w-fit items-center gap-2 px-2.5 whitespace-nowrap">
          <AgeSectionIcons section={section} />
          <h3
            className={
              isTitleVisible
                ? "text-[0.9375rem] font-semibold text-foreground"
                : "sr-only"
            }
          >
            {section.title}
          </h3>
          {section.uptime !== undefined && (
            <span className="text-sm font-medium text-foreground/70">
              {formatUptime(section.uptime)}
            </span>
          )}
        </div>
      </div>

      <ol className="contents">
        {items.map((item, index) => (
          <TimelineItem key={index} item={item} data={data} />
        ))}
      </ol>
    </section>
  );
}

function TimelineItem({
  item,
  data,
}: {
  item: TimelineSection["items"][number];
  data: TimelineData;
}) {
  switch (item.type) {
    case "villagers":
      return <Villagers block={item} data={data} />;
    case "research":
      return <Research block={item} />;
    case "moment":
      return (
        <>
          <Line event={item} />
          <Moment moment={item} data={data} />
        </>
      );
    case "unlimitedUnit":
      return (
        <>
          <Line event={item} />
          <UnlimitedUnitArrow unit={item} data={data} />
        </>
      );
  }
}

function Villagers({ block, data }: { block: VillagerBlock; data: TimelineData }) {
  const { step, task, count, startCell, cells } = block;
  const description = describeStep(step, data);
  const isNarrow = cells < 10;

  return (
    <>
      <VillagerNumbers block={block} />
      <li
        title={description}
        className={`resource-${taskToResource(task)} relative mx-px flex flex-col items-center justify-center rounded-default border bg-resource/30 ${
          step.optional ? "border-dashed border-foreground" : "border-resource"
        }`}
        style={{
          gridRow: TOWN_CENTER_ROW,
          gridColumn: `${startCell + 1} / span ${cells}`,
        }}
      >
        <span className="sr-only">{description}</span>
        <div
          aria-hidden="true"
          className={`flex items-center gap-0.5 ${isNarrow ? "flex-col" : ""}`}
        >
          {count > 1 && (
            <Count size={isNarrow ? "small" : "large"}>{count}×</Count>
          )}
          <Picture
            src={getTaskPicture(task)}
            name={formatMoveTaskLabel(task, count)}
            textClass={isNarrow ? "text-[0.625rem] tracking-tighter" : "text-xs"}
          />
        </div>
        {getOptionalCaptions(step).map((caption) => (
          <div key={caption} aria-hidden="true" className="absolute top-full">
            <Caption>{caption}</Caption>
          </div>
        ))}
      </li>
    </>
  );
}

/** Which villagers are trained when, above the block that they belong to. */
function VillagerNumbers({ block }: { block: VillagerBlock }) {
  const { lastVillager, count, trainedCount, trainingCell, startCell } = block;
  const isStart = trainedCount === 0;
  const firstCell = isStart ? startCell : trainingCell;
  const cells = startCell + block.cells - firstCell;
  const numberCount = isStart ? count : trainedCount;
  const firstNumber = lastVillager - numberCount + 1;
  const hasRoomForAll =
    !isStart && cells >= numberCount * MIN_NUMBER_CELLS;
  const numbers = hasRoomForAll
    ? Array.from({ length: numberCount }, (_, index) => firstNumber + index)
    : [numberCount > 1 ? `${firstNumber}–${lastVillager}` : lastVillager];

  return (
    <li
      aria-hidden="true"
      className="flex items-center text-center text-xs text-foreground/70 tabular-nums"
      style={{
        gridRow: NUMBERS_ROW,
        gridColumn: `${firstCell + 1} / span ${cells}`,
      }}
    >
      {numbers.map((number) => (
        <span key={number} className="flex flex-1 justify-center whitespace-nowrap">
          {number}
        </span>
      ))}
    </li>
  );
}

function Research({ block }: { block: ResearchBlock }) {
  const { step, name, startCell, cells } = block;
  const isAge = step.type === "ageUp";
  const label = isAge ? `Advance to ${getAgeLabel(name)}` : getTechnologyLabel(name);

  return (
    <li
      title={label}
      className="resource-none mx-px flex items-center justify-center rounded-default border border-resource bg-resource/30"
      style={{
        gridRow: TOWN_CENTER_ROW,
        gridColumn: `${startCell + 1} / span ${cells}`,
      }}
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        {isAge ? (
          <AgeImage title={getAgeLabel(name)} size={38} />
        ) : (
          <Picture
            src={getTechnologyPicture(name)}
            name={label}
            sizeClass={cells < 10 ? "size-6" : "size-7"}
          />
        )}
      </div>
    </li>
  );
}

/** Fades out after the last block, as the game goes on after the build. */
function OpenTownCenter({
  openEnd: { startCell, firstVillager },
}: {
  openEnd: OpenEnd;
}) {
  const villagerWidth = VILLAGER_CELLS * CELL_WIDTH;
  // Narrower if there is little room, so that it doesn't add more to scroll
  const maxWidth = OPEN_END_VILLAGERS * villagerWidth;

  return (
    <>
      <div
        aria-hidden="true"
        className="flex items-center overflow-hidden mask-fade-out text-center text-xs text-foreground/70 tabular-nums"
        style={{
          gridRow: NUMBERS_ROW,
          gridColumn: `${startCell + 1} / -1`,
          maxWidth,
        }}
      >
        {Array.from({ length: OPEN_END_VILLAGERS }, (_, index) => (
          <span key={index} className="shrink-0" style={{ width: villagerWidth }}>
            {firstVillager + index}
          </span>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="resource-none ml-px rounded-l-default border border-r-0 border-resource bg-resource/30 mask-fade-out"
        style={{
          gridRow: TOWN_CENTER_ROW,
          gridColumn: `${startCell + 1} / -1`,
          maxWidth,
        }}
      />
    </>
  );
}

/** Connects an event with the Town Center row at the time it happens. */
function Line({ event }: { event: TimelineEvent }) {
  const { startCell, contentCell, startRow, rows } = event;
  const isNextToContent = contentCell === startCell;

  return (
    <li
      aria-hidden="true"
      className="w-0 border-l border-dashed border-foreground/20"
      style={{
        gridRow: `${FIRST_EVENT_ROW} / span ${startRow + (isNextToContent ? rows : 2)}`,
        gridColumn: startCell + 1,
      }}
    />
  );
}

function Moment({ moment, data }: { moment: TimelineMoment; data: TimelineData }) {
  return (
    <li
      aria-hidden={moment.items.every(isAlreadyDescribed)}
      className="pt-3 pl-2.5"
      style={{
        gridRow: `${FIRST_EVENT_ROW + moment.startRow} / span ${moment.rows}`,
        gridColumn: `${moment.contentCell + 1} / span ${moment.cells}`,
      }}
    >
      <ol className="flex flex-wrap gap-y-2">
        {moment.items.map((item, index) => (
          <Item key={index} item={item} data={data} />
        ))}
      </ol>
    </li>
  );
}

function UnlimitedUnitArrow({
  unit: { step, startCell, cells, startRow, rows },
  data,
}: {
  unit: UnlimitedUnit;
  data: TimelineData;
}) {
  const description = describeStep(step, data);

  return (
    <li
      title={description}
      // Ends where the last picture of the strip ends
      className="pt-3 pr-4.5 pl-2.5"
      style={{
        gridRow: `${FIRST_EVENT_ROW + startRow} / span ${rows}`,
        gridColumn: `${startCell + 1} / span ${cells}`,
      }}
    >
      <span className="sr-only">{description}</span>
      <div aria-hidden="true" className="flex gap-2">
        <Captioned captions={getOptionalCaptions(step)}>
          <UnitPicture unit={step.unit} />
        </Captioned>
        <div className="flex h-11 grow items-center">
          <Arrow className="grow" />
        </div>
      </div>
    </li>
  );
}

function Item({ item, data }: { item: MomentItem; data: TimelineData }) {
  const { step, captions, cells } = item;
  const count = getPictureCount(item);
  const description = describeStep(step, data);
  const isHidden = isAlreadyDescribed(item);

  return (
    <li
      title={description}
      aria-hidden={isHidden}
      className="pr-3"
      style={{ width: cells * CELL_WIDTH }}
    >
      {!isHidden && <span className="sr-only">{description}</span>}
      <div aria-hidden="true" className="flex">
        <Captioned captions={captions}>
          {count > 1 && <Count>{count}×</Count>}
          <ItemPicture item={item} description={description} />
        </Captioned>
      </div>
    </li>
  );
}

/** By the first picture of the step, or by the villagers above. */
function isAlreadyDescribed({ step, isFirstOfStep }: MomentItem): boolean {
  return !isFirstOfStep || getNewVillagers(step) !== undefined;
}

/** Centers the captions below the picture and its count. */
function Captioned({
  captions,
  children,
}: {
  captions: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex min-h-11 items-center gap-1.5">{children}</div>
      {captions.map((caption) => (
        <Caption key={caption}>{caption}</Caption>
      ))}
    </div>
  );
}

function Caption({ children }: { children: React.ReactNode }) {
  return (
    <span className="mt-0.5 block text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-foreground/80">
      {children}
    </span>
  );
}

function getPictureCount({ step, building, tech }: MomentItem): number {
  if (building) return building.count;
  if (tech || step.type !== "trainUnit") return 1;
  return SINGLE_UNIT_ONLY_UNITS.has(step.unit) ? 1 : Number(step.count);
}

function ItemPicture({
  item: { step, building, tech },
  description,
}: {
  item: MomentItem;
  description: string;
}) {
  if (building) return <BuildingPicture building={building} />;
  if (tech) return <TechnologyPicture tech={tech} />;

  switch (step.type) {
    case "moveVillagers":
      return (
        <div className="flex items-center gap-1.25">
          <Count>{step.count}×</Count>
          <Picture
            src={getTaskPicture(step.from)}
            name={formatMoveTaskLabel(step.from, step.count)}
          />
          <Arrow />
          <Picture
            src={getTaskPicture(step.to)}
            name={formatMoveTaskLabel(step.to, step.count)}
          />
        </div>
      );
    case "ageUp":
      return <AgeImage title={getAgeLabel(step.age)} size={38} />;
    case "trainUnit":
      return <UnitPicture unit={step.unit} />;
    case "lure": {
      // With villagers, the count is how many of them go there
      const label = step.animal === "deer" ? "Push" : "Lure";
      return (
        <div className="flex items-center gap-1.25">
          {step.method !== "villagers" && (
            <>
              <span className="text-[0.9375rem] font-semibold text-foreground">
                {label}
              </span>
              <Count>{step.count || 1}×</Count>
            </>
          )}
          <Picture
            src={getTaskPicture(step.animal)}
            name={formatMoveTaskLabel(step.animal, step.count)}
          />
        </div>
      );
    }
    case "trade":
      return (
        <Picture src={getResourceImagePath(step.resource)} name={step.resource} />
      );
    default:
      return (
        <span className="text-xs text-foreground text-pretty wrap-anywhere">
          {description}
        </span>
      );
  }
}

function BuildingPicture({ building }: { building: Building }) {
  return (
    <Picture
      src={getTimelinePicture("buildings", building.type)}
      name={getBuildingLabel(building.type)}
      sizeClass="size-11"
      className="rounded-default bg-slate-200 p-1.25 dark:bg-slate-600"
    />
  );
}

function UnitPicture({ unit }: { unit: string }) {
  return (
    <Picture
      src={getTimelinePicture("units", unit)}
      name={getUnitLabel(unit)}
      sizeClass="size-10.5"
    />
  );
}

function TechnologyPicture({ tech }: { tech: string }) {
  return (
    <Picture
      src={getTechnologyPicture(tech)}
      name={getTechnologyLabel(tech)}
      sizeClass="size-11"
      className="rounded-default bg-black p-1.25"
    />
  );
}

function Picture({
  src,
  name,
  sizeClass = "size-7", // All resources have the same size
  className = "rounded-md",
  textClass = "text-xs",
}: {
  src?: string;
  name: string;
  sizeClass?: string;
  className?: string;
  textClass?: string;
}) {
  if (!src) {
    return (
      <span
        className={`${textClass} text-center leading-tight font-medium text-foreground text-pretty`}
      >
        {name}
      </span>
    );
  }

  return (
    <Image
      src={src}
      alt=""
      width={96}
      height={96}
      loading="eager"
      className={`${sizeClass} ${className} shrink-0 object-contain`}
    />
  );
}

function Count({
  children,
  size = "medium",
}: {
  children: React.ReactNode;
  size?: "small" | "medium" | "large";
}) {
  const textSizes = {
    small: "text-[0.9375rem]",
    medium: "text-[1.0625rem]",
    large: "text-lg",
  };
  return (
    <span className={`${textSizes[size]} leading-tight font-bold text-foreground`}>
      {children}
    </span>
  );
}

// Rows grow if a text needs more lines than expected, so nothing overlaps
function getGridRows(eventRows: number): string {
  if (eventRows === 0) return `${GRID_ROWS} ${BOTTOM_ROW}`;
  return `${GRID_ROWS} repeat(${eventRows}, minmax(${ROW_HEIGHT}px, auto)) ${BOTTOM_ROW}`;
}

/** The steps before the first decision. Without decisions, nothing is shared. */
function getSharedSteps(steps: BuildOrderStep[]): BuildOrderStep[] {
  const decisionIndex = steps.findIndex((step) => step.type === "decision");
  return steps.slice(0, Math.max(decisionIndex, 0));
}

/** The remaining advance, if the next age is not reached before the decision. */
function getOngoingAdvance(
  sharedSteps: BuildOrderStep[],
  timesByStep: Map<BuildOrderStep, StepTime>,
  splitTime: number
): OngoingAdvance | undefined {
  const step = sharedSteps.findLast(({ type }) => type === "ageUp");
  const advance = step && timesByStep.get(step)?.townCenterResearch[0];
  if (!advance || advance.finishedAt <= splitTime) return undefined;
  return { ...advance, step, startedAt: splitTime };
}

function describeStep(step: BuildOrderStep, data: TimelineData): string {
  return describeBuildStep(
    step,
    data.stepIndexes.get(step) ?? 0,
    countVillagers(step),
    { farmChanges: data.farmChangesByStep.get(step) }
  );
}

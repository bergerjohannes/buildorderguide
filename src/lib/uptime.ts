import { BuildOrderStep } from "@/types/buildFormat";
import { isSameTechnology } from "@/lib/gameConstants";
import { countBuildingsInStep } from "@/lib/stepCounts";
import { getRequiredTech, getTechRule, isFreeTech } from "@/lib/gameRules";

// Game values and civilization bonuses as of Update 188329 (October 2026)

const VILLAGER_SECONDS = 25;
const STARTING_VILLAGERS = 3;
const TOWN_CENTER_BUILD_SECONDS = 90; // 150 seconds of work, shared by 3 builders
const MAX_TOWN_CENTERS = 100;
const MAX_VILLAGERS = 1000; // Higher counts can only be mistakes

const AGE_UP_SECONDS: Record<string, number> = {
  feudalAge: 130,
  castleAge: 160,
  imperialAge: 190,
};

// Technologies that keep the Town Center from training villagers
const TOWN_CENTER_TECH_SECONDS: Record<string, number> = {
  loom: 25,
  wheelbarrow: 75,
  handCart: 55,
  townWatch: 25,
  townPatrol: 40,
};

const ECONOMIC_TECH_SECONDS: Record<string, number> = {
  doubleBitAxe: 25,
  bowSaw: 50,
  twoManSaw: 100,
  horseCollar: 20,
  heavyPlow: 40,
  cropRotation: 70,
  goldMining: 30,
  goldShaftMining: 75,
  stoneMining: 30,
  stoneShaftMining: 75,
  fishingLines: 20,
  gillnets: 30,
  caravan: 40,
  guilds: 50,
};

interface UptimeBonus {
  extraStartingVillagers?: number;
  firstVillagerDelay?: number; // Loom can be researched in the meantime
  openingDelayWithoutLoom?: number;
  ageUpSpeed?: number;
  workRates?: Record<string, number>; // Town Center speed in each age
  techSeconds?: Record<string, number>; // Replaces the regular research time
  townCenterBuildSpeeds?: Record<string, number>; // In each age
  freeVillagersPerAge?: number;
  hasFreeVillagerPerEconomicTech?: boolean;
}

// Civilizations that are not listed have no bonus that changes the uptime
const UPTIME_BONUSES: Record<string, UptimeBonus> = {
  Bengalis: { freeVillagersPerAge: 2 },
  // They start without food, so 6 villagers first gather the 50 for a villager
  Chinese: { extraStartingVillagers: 3, firstVillagerDelay: 25 },
  Cumans: { townCenterBuildSpeeds: { feudalAge: 1 / 1.8 } },
  Goths: { techSeconds: { loom: 1 } },
  Malay: { ageUpSpeed: 1.66 },
  // They start housed, so without Loom the Town Center waits for the first house
  Maya: { extraStartingVillagers: 1, openingDelayWithoutLoom: 12.5 },
  Persians: {
    workRates: {
      darkAge: 1.05,
      feudalAge: 1.1,
      castleAge: 1.15,
      imperialAge: 1.2,
    },
  },
  // Their team bonus speeds up every technology except advancing to an age
  Portuguese: {
    techSeconds: {
      loom: 20,
      wheelbarrow: 60,
      handCart: 44,
      townWatch: 20,
      townPatrol: 32,
    },
  },
  Romans: { townCenterBuildSpeeds: { castleAge: 1.05, imperialAge: 1.05 } },
  Sicilians: { townCenterBuildSpeeds: { castleAge: 2, imperialAge: 2 } },
  Spanish: { townCenterBuildSpeeds: { castleAge: 1.3, imperialAge: 1.3 } },
  Vietnamese: { techSeconds: { wheelbarrow: 37.5, handCart: 27.5 } },
  Wei: { hasFreeVillagerPerEconomicTech: true },
};

interface Timeline {
  civilization: string;
  bonus: UptimeBonus;
  villagers: number;
  townCenters: number[]; // When each Town Center is free again, in seconds
  freeVillagersAt: number[]; // When each unused free villager appears
  techsFinishedAt: Record<string, number>; // Uses lowercase names
  townCenterResearch: TownCenterResearch[];
  currentTime: number; // When the steps so far are done, apart from research
  uptimes: Record<string, number>; // When each age is reached
}

interface UptimeSettings {
  civilization: string;
  population: number; // When clicking up to Feudal Age, including the scout
  hasLoom: boolean;
  feudalVillagers: number;
}

export function calculateUptimes({
  civilization,
  population,
  hasLoom,
  feudalVillagers,
}: UptimeSettings): { feudalAge: number; castleAge: number } {
  let timeline = createTimeline(civilization);
  if (hasLoom) timeline = researchTech(timeline, "loom");
  timeline = reachVillagerCount(timeline, population - 1);
  timeline = advanceToAge(timeline, "feudalAge");
  timeline = reachVillagerCount(timeline, timeline.villagers + feudalVillagers);
  timeline = advanceToAge(timeline, "castleAge");

  const { feudalAge, castleAge } = timeline.uptimes;
  return { feudalAge, castleAge };
}

/**
 * The earliest time in seconds at which each "newAge" step can be reached, when
 * the Town Centers never idle. Expects steps with recalculated resources. Every
 * branch continues from the steps before the first decision.
 */
export function getUptimesByStep(
  steps: BuildOrderStep[],
  civilization: string
): Map<BuildOrderStep, number> {
  const uptimesByStep = new Map<BuildOrderStep, number>();

  for (const { step, after } of applySteps(steps, civilization)) {
    if (step.type === "newAge" && after.uptimes[step.age] !== undefined) {
      uptimesByStep.set(step, after.uptimes[step.age]);
    }
  }

  return uptimesByStep;
}

/** A technology or the advance to an age, which keeps a Town Center busy. */
export interface TownCenterResearch {
  name: string;
  startedAt: number;
  finishedAt: number;
}

export interface StepTime {
  startedAt: number;
  finishedAt: number;
  townCenterResearch: TownCenterResearch[];
}

/**
 * When each step starts and ends, in seconds. New villagers start when a Town
 * Center is free, so research there leaves a gap before them.
 */
export function getTimesByStep(
  steps: BuildOrderStep[],
  civilization: string
): Map<BuildOrderStep, StepTime> {
  const timesByStep = new Map<BuildOrderStep, StepTime>();

  for (const { step, before, after } of applySteps(steps, civilization)) {
    const hasNewVillagers = after.villagers > before.villagers;
    const startedAt = hasNewVillagers
      ? Math.max(
          before.currentTime,
          before.townCenters[0],
          before.bonus.firstVillagerDelay ?? 0
        )
      : before.currentTime;
    timesByStep.set(step, {
      startedAt,
      finishedAt: Math.max(startedAt, after.currentTime),
      townCenterResearch: after.townCenterResearch.slice(
        before.townCenterResearch.length
      ),
    });
  }

  return timesByStep;
}

export function getStartingVillagers(civilization: string): number {
  return createTimeline(civilization).villagers;
}

export function formatUptime(uptime: number): string {
  // Avoids losing a second to floating point errors such as 499.9999999
  const totalSeconds = Math.floor(Number(uptime.toFixed(3)));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function createTimeline(civilization: string): Timeline {
  const bonus = UPTIME_BONUSES[civilization] ?? {};

  return {
    civilization,
    bonus,
    villagers: STARTING_VILLAGERS + (bonus.extraStartingVillagers ?? 0),
    townCenters: [0],
    freeVillagersAt: [],
    techsFinishedAt: {},
    townCenterResearch: [],
    currentTime: 0,
    uptimes: {},
  };
}

// Every branch continues from the steps before the first decision
function applySteps(
  steps: BuildOrderStep[],
  civilization: string
): { step: BuildOrderStep; before: Timeline; after: Timeline }[] {
  const appliedSteps = [];
  let timeline = createTimeline(civilization);
  let timelineAtSplit: Timeline | undefined;

  for (const step of steps) {
    if (step.type === "decision") {
      timelineAtSplit ??= timeline;
      timeline = timelineAtSplit;
      continue;
    }

    const before = timeline;
    timeline = applyStep(before, step);
    appliedSteps.push({ step, before, after: timeline });
  }

  return appliedSteps;
}

function applyStep(timeline: Timeline, step: BuildOrderStep): Timeline {
  const { food, wood, gold, stone, build } = step.resources;
  const villagers = food + wood + gold + stone + build;

  if (step.type === "ageUp") {
    // Some builds only describe the opening in text, so the time is unknown
    const isStartKnown =
      step.age === "feudalAge"
        ? villagers >= timeline.villagers
        : timeline.uptimes.feudalAge !== undefined;
    return isStartKnown && villagers <= MAX_VILLAGERS
      ? advanceToAge(timeline, step.age)
      : timeline;
  }

  if (step.type === "newAge") {
    return waitUntil(timeline, timeline.uptimes[step.age] ?? 0);
  }

  let nextTimeline = reachVillagerCount(timeline, villagers);
  if (step.optional) return nextTimeline;

  if (step.type === "research") {
    nextTimeline = (step.tech ?? []).reduce(researchTech, nextTimeline);
  }

  // A Town Center in the Dark Age is the first one of a nomad start
  const newTownCenters = countBuildingsInStep(step, "townCenter");
  return getAgeAt(nextTimeline, nextTimeline.currentTime) === "darkAge"
    ? nextTimeline
    : addTownCenters(nextTimeline, newTownCenters);
}

function reachVillagerCount(timeline: Timeline, villagers: number): Timeline {
  const isReachable =
    villagers > timeline.villagers && villagers <= MAX_VILLAGERS;
  if (!isReachable) return timeline;

  let nextTimeline = timeline;
  while (nextTimeline.villagers < villagers) {
    nextTimeline = addVillager(nextTimeline);
  }
  return nextTimeline;
}

function addVillager(timeline: Timeline): Timeline {
  const villagers = timeline.villagers + 1;
  const startedAt = Math.max(
    timeline.townCenters[0],
    timeline.bonus.firstVillagerDelay ?? 0
  );
  const trainedAt =
    startedAt + VILLAGER_SECONDS / getWorkRateAt(timeline, startedAt);
  const [nextFreeVillagerAt, ...otherFreeVillagersAt] =
    timeline.freeVillagersAt;

  if (nextFreeVillagerAt !== undefined && nextFreeVillagerAt <= trainedAt) {
    return {
      ...timeline,
      villagers,
      freeVillagersAt: otherFreeVillagersAt,
      currentTime: Math.max(timeline.currentTime, nextFreeVillagerAt),
    };
  }

  return {
    ...timeline,
    villagers,
    townCenters: replaceTime(timeline.townCenters, 0, trainedAt),
    currentTime: Math.max(timeline.currentTime, trainedAt),
  };
}

function researchTech(timeline: Timeline, tech: string): Timeline {
  if (isFreeTech(tech, timeline.civilization)) return timeline;

  const townCenterSeconds =
    findTechSeconds(timeline.bonus.techSeconds, tech) ??
    findTechSeconds(TOWN_CENTER_TECH_SECONDS, tech);
  if (townCenterSeconds !== undefined) {
    return researchAtTownCenter(timeline, tech, townCenterSeconds);
  }

  // Other technologies don't keep a Town Center busy
  const seconds = findTechSeconds(ECONOMIC_TECH_SECONDS, tech);
  if (seconds === undefined) return timeline;

  const startedAt = Math.max(
    timeline.currentTime,
    getRequiredTechFinishedAt(timeline, tech)
  );
  return finishTech(timeline, tech, startedAt + seconds);
}

function researchAtTownCenter(
  timeline: Timeline,
  tech: string,
  seconds: number
): Timeline {
  const { townCenters } = timeline;
  const requiredTechFinishedAt = getRequiredTechFinishedAt(timeline, tech);
  // Of the Town Centers that are free by then, the last one waits the shortest
  const freeTownCenters = townCenters.filter(
    (freeAt) => freeAt <= requiredTechFinishedAt
  );
  const townCenterIndex = Math.max(0, freeTownCenters.length - 1);
  const startedAt = Math.max(
    townCenters[townCenterIndex],
    requiredTechFinishedAt
  );
  const finishedAt = startedAt + seconds / getWorkRateAt(timeline, startedAt);

  return finishTech(
    {
      ...timeline,
      townCenters: replaceTime(townCenters, townCenterIndex, finishedAt),
      townCenterResearch: [
        ...timeline.townCenterResearch,
        { name: tech, startedAt, finishedAt },
      ],
    },
    tech,
    finishedAt
  );
}

function finishTech(
  timeline: Timeline,
  tech: string,
  finishedAt: number
): Timeline {
  const isEconomicTech =
    findTechSeconds(ECONOMIC_TECH_SECONDS, tech) !== undefined ||
    ["wheelbarrow", "handcart"].includes(tech.toLowerCase());
  const hasFreeVillager =
    isEconomicTech && timeline.bonus.hasFreeVillagerPerEconomicTech;

  return {
    ...timeline,
    techsFinishedAt: {
      ...timeline.techsFinishedAt,
      [tech.toLowerCase()]: finishedAt,
    },
    freeVillagersAt: hasFreeVillager
      ? sortTimes([...timeline.freeVillagersAt, finishedAt])
      : timeline.freeVillagersAt,
  };
}

function advanceToAge(timeline: Timeline, age: string): Timeline {
  const { bonus, townCenters, techsFinishedAt, currentTime } = timeline;
  const seconds = AGE_UP_SECONDS[age];
  if (seconds === undefined) return timeline;

  const hasLoom = techsFinishedAt.loom !== undefined;
  const delay =
    age === "feudalAge" && !hasLoom ? bonus.openingDelayWithoutLoom ?? 0 : 0;
  const clickedAt = Math.max(townCenters[0], currentTime) + delay;
  const speed = (bonus.ageUpSpeed ?? 1) * getWorkRateAt(timeline, clickedAt);
  const reachedAt = clickedAt + seconds / speed;
  const newFreeVillagers = Array<number>(bonus.freeVillagersPerAge ?? 0).fill(
    reachedAt
  );

  return {
    ...timeline,
    currentTime: clickedAt,
    freeVillagersAt: sortTimes([
      ...timeline.freeVillagersAt,
      ...newFreeVillagers,
    ]),
    townCenters: replaceTime(townCenters, 0, reachedAt),
    townCenterResearch: [
      ...timeline.townCenterResearch,
      { name: age, startedAt: clickedAt, finishedAt: reachedAt },
    ],
    uptimes: { ...timeline.uptimes, [age]: reachedAt },
  };
}

function addTownCenters(timeline: Timeline, count: number): Timeline {
  if (!Number.isInteger(count) || count <= 0) return timeline;

  const { bonus, currentTime } = timeline;
  const age = getAgeAt(timeline, currentTime);
  const buildSpeed = bonus.townCenterBuildSpeeds?.[age] ?? 1;
  const finishedAt = currentTime + TOWN_CENTER_BUILD_SECONDS / buildSpeed;
  const newTownCenters = Array<number>(Math.min(count, MAX_TOWN_CENTERS)).fill(
    finishedAt
  );

  return {
    ...timeline,
    townCenters: sortTimes([...timeline.townCenters, ...newTownCenters]),
  };
}

function waitUntil(timeline: Timeline, time: number): Timeline {
  return {
    ...timeline,
    currentTime: Math.max(timeline.currentTime, time),
    townCenters: timeline.townCenters.map((freeAt) => Math.max(freeAt, time)),
  };
}

// While advancing, the previous age and its bonuses still apply
function getAgeAt({ uptimes }: Timeline, time: number): string {
  const reachedAges = Object.keys(AGE_UP_SECONDS).filter(
    (age) => uptimes[age] <= time
  );
  return reachedAges.at(-1) ?? "darkAge";
}

function getRequiredTechFinishedAt(timeline: Timeline, tech: string): number {
  const requiredTech = getRequiredTech(
    getTechRule(tech),
    timeline.civilization
  );
  return timeline.techsFinishedAt[requiredTech?.toLowerCase() ?? ""] ?? 0;
}

function getWorkRateAt(timeline: Timeline, time: number): number {
  return timeline.bonus.workRates?.[getAgeAt(timeline, time)] ?? 1;
}

function findTechSeconds(
  techSeconds: Record<string, number> | undefined,
  tech: string
): number | undefined {
  return Object.entries(techSeconds ?? {}).find(([knownTech]) =>
    isSameTechnology(knownTech, tech)
  )?.[1];
}

function replaceTime(times: number[], index: number, time: number): number[] {
  return sortTimes(times.map((item, i) => (i === index ? time : item)));
}

function sortTimes(times: number[]): number[] {
  return [...times].sort((a, b) => a - b);
}

import { Building } from "@/types/buildFormat";
import { getBuildingLabel } from "@/lib/gameConstants";
import { pluralize } from "@/lib/pluralization";

// Walls are an action, so they have no count
const WALL_TEXTS: Record<string, string> = {
  wall: "Wall Up",
  palisadeWall: "Wall Up",
  stoneWall: "Wall Up with Stone",
};

export function getWallText(buildingType: string): string | undefined {
  return WALL_TEXTS[buildingType];
}

/** E.g. "2 Houses + Wall Up". Walls are last, so "Build" can be in front. */
export function formatBuildings(buildings: Building[]): string {
  const wallTexts = buildings.flatMap(({ type }) => getWallText(type) ?? []);
  const otherTexts = buildings
    .filter(({ type }) => !getWallText(type))
    .map(formatBuilding);

  return [...otherTexts, ...new Set(wallTexts)].join(" + ");
}

/** E.g. "1 Builds House + Wall Up" or "1 Walls Up" */
export function formatBuilders(count: number, buildings: Building[]): string {
  const text = formatBuildings(buildings);
  const hasOnlyWalls = buildings.every(({ type }) => getWallText(type));

  if (hasOnlyWalls) {
    return `${count} ${count > 1 ? text : text.replace(/^Wall/, "Walls")}`;
  }
  return `${count} Build${count > 1 ? "" : "s"} ${text}`;
}

function formatBuilding({ type, count }: Building): string {
  const name = type === "archeryRange" ? "Range" : getBuildingLabel(type);
  return count > 1 ? `${count} ${pluralize(name, count)}` : name;
}

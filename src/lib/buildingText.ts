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
  const { walls, otherBuildings } = splitWalls(buildings);
  return [...otherBuildings, ...walls].map(formatBuilding).join(" + ");
}

/** E.g. "1 Builds House + Wall Up" or "1 Walls Up" */
export function formatBuilders(count: number, buildings: Building[]): string {
  const text = formatBuildings(buildings);
  const hasOnlyWalls = splitWalls(buildings).otherBuildings.length === 0;

  if (hasOnlyWalls) {
    return `${count} ${count > 1 ? text : text.replace(/^Wall/, "Walls")}`;
  }
  return `${count} Build${count > 1 ? "" : "s"} ${text}`;
}

function splitWalls(buildings: Building[]) {
  return {
    walls: buildings.filter(({ type }) => getWallText(type)),
    otherBuildings: buildings.filter(({ type }) => !getWallText(type)),
  };
}

function formatBuilding({ type, count }: Building): string {
  const wallText = getWallText(type);
  if (wallText) return wallText;

  const name = type === "archeryRange" ? "Range" : getBuildingLabel(type);
  return count > 1 ? `${count} ${pluralize(name, count)}` : name;
}

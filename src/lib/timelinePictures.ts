import timelinePictures from "@/data/timelinePictures.json";
import uniqueTechnologies from "@/data/uniqueTechnologies.json";
import { getResourceImagePath } from "@/lib/imageUtils";
import { normalizeTaskIdentifier, taskToResource } from "@/lib/taskUtils";

type PictureCategory = keyof typeof timelinePictures;

/** Returns undefined when there is no picture, so the name is shown instead. */
export function getTimelinePicture(
  category: PictureCategory,
  name: string
): string | undefined {
  if (!timelinePictures[category].includes(name)) return undefined;
  return `/images/Timeline/${category}/${name}.webp`;
}

export function getBuildingPicture(building: string): string | undefined {
  // Both walls are shown as "Wall Up"
  const name = building === "wall" ? "palisadeWall" : building;
  return getTimelinePicture("buildings", name);
}

/** The game has one picture for all unique technologies of an age. */
export function getTechnologyPicture(technology: string): string | undefined {
  if (uniqueTechnologies.castleAge.includes(technology)) {
    return "/images/Timeline/technologies/uniqueTechCastleAge.webp";
  }
  if (uniqueTechnologies.imperialAge.includes(technology)) {
    return "/images/Timeline/technologies/uniqueTechImperialAge.webp";
  }
  return getTimelinePicture("technologies", technology);
}

export function getTaskPicture(task: string): string | undefined {
  const normalizedTask = normalizeTaskIdentifier(task);

  if (["farm", "farms"].includes(normalizedTask)) {
    return getTimelinePicture("buildings", "farm");
  }
  if (["food", "foodundertc"].includes(normalizedTask)) {
    return getResourceImagePath("food");
  }
  if (["wood", "gold", "stone", "build"].includes(normalizedTask)) {
    return getResourceImagePath(taskToResource(task));
  }
  return getTimelinePicture("tasks", task);
}

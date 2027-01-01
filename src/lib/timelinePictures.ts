import timelinePictures from "@/data/timelinePictures.json";
import uniqueTechnologies from "@/data/uniqueTechnologies.json";
import { isSameTechnology } from "@/lib/gameConstants";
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

/** The game has one picture for all unique technologies of an age. */
export function getTechnologyPicture(technology: string): string | undefined {
  const isTechnology = (name: string) => isSameTechnology(name, technology);

  if (uniqueTechnologies.castleAge.some(isTechnology)) {
    return "/images/Timeline/technologies/uniqueTechCastleAge.webp";
  }
  if (uniqueTechnologies.imperialAge.some(isTechnology)) {
    return "/images/Timeline/technologies/uniqueTechImperialAge.webp";
  }
  // Some builds use other capitalizations than the files
  const pictureName = timelinePictures.technologies.find(isTechnology);
  return pictureName && getTimelinePicture("technologies", pictureName);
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

import { toTitleCaseLabel } from "@/lib/text";

function convertCamelCaseToReadable(camelCaseString: string): string {
  // Insert spaces before capital letters and numbers
  const readable = camelCaseString
    .replace(/([a-z])([A-Z])/g, '$1 $2') // camelCase -> camel Case
    .replace(/([a-zA-Z])(\d)/g, '$1 $2') // letter followed by number -> letter number  
    .replace(/(\d)([a-zA-Z])/g, '$1 $2'); // number followed by letter -> number letter

  // Split into words and apply smart capitalization
  const words = readable.split(/\s+/);
  const capitalizedWords = words.map((word, index) => 
    smartCapitalize(word, index === 0)
  );

  return capitalizedWords.join(' ');
}

const SPECIAL_TASK_LABELS: Record<string, string> = {
  foodundertc: "Food Under TC",
};

export function convertTaskToReadableText(taskString: string): string {
  const normalizedTask = taskString.trim().toLowerCase();

  if (SPECIAL_TASK_LABELS[normalizedTask]) {
    return SPECIAL_TASK_LABELS[normalizedTask];
  }

  const readable = convertCamelCaseToReadable(taskString);
  return toTitleCaseLabel(readable);
}

// Special game terms that should be capitalized
const SPECIAL_TERMS = {
  resources: ['gold', 'food', 'wood', 'stone', 'tree'],
  buildings: [
    'barracks', 'range', 'archeryrange', 'stable', 'market', 'blacksmith', 'mill',
    'lumbercamp', 'miningcamp', 'dock', 'monastery', 'university', 'castle',
    'towncenter', 'house', 'farm', 'wall', 'gate', 'tower', 'outpost', 'wonder',
    'feitoria', 'krepost', 'donjon'
  ],
  units: [
    'villager', 'militia', 'archer', 'spearman', 'scout', 'knight', 'crossbow',
    'longsword', 'pikeman', 'cavalry', 'monk', 'catapult', 'trebuchet', 'bombard',
    'cannon', 'galley', 'warship', 'transport'
  ],
  technologies: [
    'loom', 'wheelbarrow', 'handcart', 'horsecollar', 'heavyplow', 'croppotation',
    'doubleribtaxes', 'coinage', 'banking', 'guilds', 'forging', 'ironsting',
    'blastfurnace', 'scalemailarmor', 'chainmailarmor', 'platemailarmor',
    'fletching', 'boddkinpoint', 'bracer', 'paddedarcherarmor', 'leatherarcherarmor',
    'ringarcherarmor'
  ],
  ages: ['darkage', 'feudalage', 'castleage', 'imperialage']
};

function isSpecialTerm(word: string): boolean {
  const lowerWord = word.toLowerCase();
  return SPECIAL_TERMS.resources.includes(lowerWord) ||
         SPECIAL_TERMS.buildings.includes(lowerWord) ||
         SPECIAL_TERMS.units.includes(lowerWord) ||
         SPECIAL_TERMS.technologies.includes(lowerWord) ||
         SPECIAL_TERMS.ages.includes(lowerWord);
}

function capitalizeWord(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function smartCapitalize(word: string, isFirstWord: boolean = false): string {
  if (isFirstWord || isSpecialTerm(word)) {
    return capitalizeWord(word);
  }
  return word.toLowerCase();
}

import Image from "next/image";
import Arrow from "@/components/Arrow";
import { AgeSection } from "@/lib/ageSections";

const AGES = [
  { title: "Dark Age", image: "/images/Ages/dark_age_de.png" },
  { title: "Feudal Age", image: "/images/Ages/feudal_age_de.png" },
  { title: "Castle Age", image: "/images/Ages/castle_age_de.png" },
  { title: "Imperial Age", image: "/images/Ages/imperial_age_de.png" },
];

interface AgeSectionIconsProps {
  section: AgeSection;
}

/** The icon of the age, or "previous age → next age" while advancing. */
export default function AgeSectionIcons({ section }: AgeSectionIconsProps) {
  const ageIndex = AGES.findIndex((age) => section.title.includes(age.title));

  if (!section.isTransition) return <AgeImage title={AGES[ageIndex].title} />;

  return (
    <div className="flex items-center space-x-1">
      <AgeImage title={AGES[ageIndex - 1].title} />
      <Arrow />
      <AgeImage title={AGES[ageIndex].title} />
    </div>
  );
}

interface AgeImageProps {
  title: string;
  size?: number;
}

export function AgeImage({ title, size = 24 }: AgeImageProps) {
  const age = AGES.find((item) => item.title === title) ?? AGES[0];
  return (
    <Image
      src={age.image}
      alt={age.title}
      width={size}
      height={size}
      loading="eager"
    />
  );
}

"use client";

import Navigation from "@/components/Navigation";
import Header from "@/components/Header";
import Dropdown from "@/components/Dropdown";
import { useState } from "react";
import Image from "next/image";
import civData from "@/data/civData.json";
import { calculateUptimes, formatUptime } from "@/lib/uptime";

interface Civilization {
  name: string;
  uniqueUnits: string[];
  uniqueTechs: string[];
}

export default function UptimePage() {
  const [selectedCiv, setSelectedCiv] = useState<string>("Generic");
  const [population, setPopulation] = useState<string>("23");
  const [loom, setLoom] = useState<string>("Yes");
  const [fcBonus, setFcBonus] = useState<string>("+2");

  const civilizations: Civilization[] = civData.civilizations;

  const uptimes = calculateUptimes({
    civilization: selectedCiv,
    population: parseInt(population),
    hasLoom: loom === "Yes",
    feudalVillagers: parseInt(fcBonus),
  });

  // Create options for dropdowns
  const civOptions = [
    { value: "Generic", icon: "/images/Civs/generic.png" },
    { value: "Meso", icon: "/images/Civs/meso.png" },
    { value: "South American", icon: "/images/Civs/south american.png" },
    ...civilizations.map((civ) => ({
      value: civ.name,
      icon: `/images/Civs/${civ.name.toLowerCase()}.png`
    }))
  ];

  const popOptions = Array(24)
    .fill(null)
    .map((_, i) => ({ value: (i + 12).toString() }));
  
  const loomOptions = [
    { value: "Yes" },
    { value: "No" }
  ];
  
  const fcOptions = Array(6)
    .fill(null)
    .map((_, i) => ({ value: `+${i}` }));


  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="max-w-4xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          <Header 
            text="Uptime Calculator" 
            subtitle="Select civilization, population when clicking up (including scout), and whether you researched loom to find out what time you should reach with flawless execution." 
          />

          <div className="flex flex-col mx-auto w-11/12 max-w-md my-12 space-y-6">
            <Dropdown
              value={selectedCiv}
              onChange={setSelectedCiv}
              options={civOptions}
              label="Civilization"
            />

            <Dropdown
              value={population}
              onChange={setPopulation}
              options={popOptions}
              label="Pop"
            />

            <Dropdown
              value={loom}
              onChange={setLoom}
              options={loomOptions}
              label="Loom"
            />

            <Dropdown
              value={fcBonus}
              onChange={setFcBonus}
              options={fcOptions}
              label="FC"
            />
          </div>

      {/* Uptime Results */}
      <div className="text-center pb-10">
        <div className="inline-block">
          <div className="p-6 mx-4">
            <div className="flex justify-center space-x-8">
              <div className="text-center">
                <div className="flex items-center justify-center space-x-2 mb-2">
                  <Image
                    src="/images/Ages/feudal_age_de.png"
                    alt="Feudal Age"
                    width={20}
                    height={20}
                  />
                  <div className="text-sm text-foreground text-pretty">Feudal Age</div>
                </div>
                <div className="text-3xl font-bold text-foreground text-pretty">
                  {formatUptime(uptimes.feudalAge)}
                </div>
              </div>
              <div className="text-center">
                <div className="flex items-center justify-center space-x-2 mb-2">
                  <Image
                    src="/images/Ages/castle_age_de.png"
                    alt="Castle Age"
                    width={20}
                    height={20}
                  />
                  <div className="text-sm text-foreground text-pretty">Castle Age</div>
                </div>
                <div className="text-3xl font-bold text-foreground text-pretty">
                  {formatUptime(uptimes.castleAge)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
        </div>
      </main>
    </div>
  );
}

// Writes site/pets.js, the landing page's copy of the crew characters, from src/crewPets.ts.
// Run after changing the art: node scripts/site-pets.mjs
import { writeFileSync } from "node:fs";
import { PETS, petLayers } from "../src/crewPets.ts";

const pets = PETS.map((pet) => {
  const { body, eyes } = petLayers(pet);
  return { id: pet.id, name: pet.name, tile: pet.tile, body, eyes };
});
const out = new URL("../site/pets.js", import.meta.url);
writeFileSync(out, `/* Made by scripts/site-pets.mjs from src/crewPets.ts. Don't edit. */\nwindow.DESK_PETS = ${JSON.stringify(pets)};\n`);
console.log(`${pets.length} pets`);

// The characters crews use as icons. Original art, drawn for Desk as 16×16 pixel grids.

export interface Pet {
  id: string;
  name: string;
  /** Behind the character. Its own color, so the dark outline shows in every theme. */
  tile: string;
  /** The color its closed eyes are drawn on, if not its body's (B). */
  lid?: string;
  /** Color by letter. K (outline), E (eyes) and W (their shine) have defaults. */
  colors: Record<string, string>;
  /** 16 rows of the left half, top to bottom; the right half mirrors it. "." is empty. */
  art: string;
}

export const PETS: Pet[] = [
  {
    id: "cat", name: "Cat", tile: "#ffd9a8",
    colors: { B: "#f59b42", D: "#d2721e", L: "#ffe9cf", P: "#ffb3b3", C: "#ff8f8f", N: "#7a3524" },
    art: `
      ........ .KK..... .KBKK... .KPBBKKK
      .KPBBBBD .KBBBBBD KBBBBBBB KBBWEBBB
      KBBEEBBB KBCCBLLN KBCCLLKL KBBBLLLK
      .KBBBLLL ..KKBBBB ....KKKK ........`,
  },
  {
    id: "pup", name: "Pup", tile: "#cfe6ff",
    colors: { B: "#f3dfc1", D: "#a8693f", L: "#fff8ea", P: "#f2788f", C: "#ffab9c", N: "#3a2626" },
    art: `
      ........ ........ ....KKKK ..KKBBBB
      .KDDBBBB KDDDKBBB KDDDKBBB KDDKWEBB
      KDDKEEBB KDDKCCLN .KKKCCLN ...KBLLK
      ...KBBLP ....KBBP .....KKK ........`,
  },
  {
    id: "bunny", name: "Bunny", tile: "#dcd0ff",
    colors: { B: "#ffffff", D: "#d9d3ea", P: "#ff9fc0", C: "#ffb3cf", N: "#e0557f" },
    art: `
      ...KK... ..KBBK.. ..KBPK.. ..KBPK..
      ..KBPK.. ..KBPBKK ..KBBBBB .KBBBBBB
      .KBEEBBB .KBEEBBB KBCCBBBN KBCCBBKB
      .KBBBBBK .KDBBBBB ..KKDDDD ....KKKK`,
  },
  {
    id: "fox", name: "Fox", tile: "#c9f0dd",
    colors: { B: "#f0642f", L: "#fff3e4", P: "#4a2a2a", C: "#ffb199", N: "#33201f" },
    art: `
      ........ KK...... KPK..... KPBK....
      KBBBKKKK KBBBBBBB KBBBBBBB KBBWEBBB
      KLBEEBBB KLLLLBBB .KLCCLBB ..KLCLLB
      ...KLLLN ....KKLN ......KK ........`,
  },
  {
    id: "panda", name: "Panda", tile: "#ffd0dc", lid: "D",
    colors: { B: "#ffffff", D: "#35323f", C: "#ff9fb5", N: "#2b2733", E: "#0d0b12" },
    art: `
      ........ ..KK.... .KDDK... .KDDDKKK
      ..KKBBBB ..KBBBBB .KBBDDBB .KBDWEDB
      .KBDEEDB .KBDDDBN .KCCBBBN .KCCBBKB
      ..KBBBBK ...KBBBB ....KKKK ........`,
  },
  {
    id: "frog", name: "Frog", tile: "#fff0a6",
    colors: { B: "#6ccb5f", L: "#d6f5b8", P: "#ffffff", C: "#ff9d8a", N: "#2f7a37" },
    art: `
      ........ ..KKKK.. .KPPPPK. .KPWEPK.
      .KPEEPKK .KBPPBBB KBBBBBBB KBBBBBBN
      KBBBBBBB KCCKBBBB KCCBKKKK KBLLLLLL
      .KBLLLLL ..KKLLLL ....KKKK ........`,
  },
  {
    id: "penguin", name: "Penguin", tile: "#bfeaf5", lid: "L",
    colors: { B: "#3f5f9e", L: "#ffffff", P: "#ffb52e", C: "#ffa3b1", N: "#ffb52e" },
    art: `
      ........ ....KKKK ...KBBBB ..KBBBBB
      ..KBLLBB .KBLLLLB .KBLEELL .KBLEELL
      .KBCCLNN .KBCCLLN KBKLLLLL KBKLLLLL
      KKBLLLLL ..KBLLLL ..KPPKKK ...KK...`,
  },
  {
    id: "chick", name: "Chick", tile: "#ffc9b0",
    colors: { B: "#ffd93b", D: "#f0b21c", P: "#ff8a2b", C: "#ff9d7a", N: "#ff7a1f" },
    art: `
      .......K ......KD ......KB ....KKBB
      ...KBBBB ..KBBBBB .KBBBBBB .KBBWEBB
      .KBBEEBB KBBCCBNN KDBCCBBN KDDBBBBB
      .KKBBBBB ...KDBBB ....KKPK .....KKK`,
  },
  {
    id: "axolotl", name: "Axolotl", tile: "#c4f2ea",
    colors: { B: "#ffb6d0", L: "#ffe0ec", P: "#e0447f", C: "#ff7fa8" },
    art: `
      ........ ........ KK..KKKK KPKKBBBB
      .KPKBBBB KKKBBBBB KPPBBBBB KKKBWEBB
      KPKBEEBB .KPBBBBB KPKCCBBB KKKCCBKB
      ..KBBBBK ...KKLLL .....KKK ........`,
  },
  {
    id: "octopus", name: "Octopus", tile: "#ffe0a3",
    colors: { B: "#a274e8", D: "#7d50c7", L: "#c9a8f7", C: "#ff92c2" },
    art: `
      ........ ....KKKK ...KBBBB ..KBLLBB
      .KBLBBBB .KBBBBBB .KBBWEBB .KBBEEBB
      .KBCCBBB .KBCCBKB .KBBBBBK KBBBBBBB
      KBKBBKBB KDKKDKKD .K.KDK.K ....K...`,
  },
  {
    id: "robot", name: "Robot", tile: "#d5dcf0", lid: "S",
    colors: { B: "#8fa3c7", D: "#637aa3", L: "#c8d5ee", P: "#ff5d5d", S: "#1c2a45", G: "#63f0d0", E: "#63f0d0" },
    art: `
      ......KK ......KP ......KP .......K
      ..KKKKKK .KLLLLLL .KBBBBBB KKBSSSSS
      KDBSEESS KDBSEESS KKBSSSSG .KBSSSSS
      .KBBBBBB .KDDDDDD ..KKKKKK ........`,
  },
  {
    id: "ghost", name: "Ghost", tile: "#b9c2ff",
    colors: { B: "#ffffff", D: "#d3daf7", C: "#ff9fc4", N: "#4a4570" },
    art: `
      ........ .....KKK ...KKBBB ..KBBBBB
      ..KBBBBB .KBBBBBB .KBBEEBB .KBBEEBB
      .KBBEEBB .KBCCBBN .KBCCBBN .KBBBBBB
      .KBBBBBB .KDBBKBB .KDKK.KD ..K....K`,
  },
];

const INK = { K: "#2b2333", E: "#1d1726", W: "#ffffff" };

export const isPet = (id: unknown): id is string => PETS.some((p) => p.id === id);

/** A crew's character. Without one of its own (or if Desk no longer has it), always the same one for that crew. */
export function petFor(icon: string | undefined, seed: string): Pet {
  const own = PETS.find((p) => p.id === icon);
  if (own) return own;
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PETS[hash % PETS.length];
}

/** A random character for a new crew, from those the fewest crews have. */
export function freshPet(used: (string | undefined)[], random = Math.random): string {
  const count = (id: string) => used.filter((u) => u === id).length;
  const least = Math.min(...PETS.map((p) => count(p.id)));
  const open = PETS.filter((p) => count(p.id) === least);
  return open[Math.floor(random() * open.length)].id;
}

/** A random character other than this one. */
export function otherPet(id: string, random = Math.random): string {
  const rest = PETS.filter((p) => p.id !== id);
  return rest[Math.floor(random() * rest.length)].id;
}

export type PetLayer = { color: string; d: string }[];

/** SVG paths, one per color: everything with the eyes closed, and the open eyes to go on top. */
export function petLayers(pet: Pet): { body: PetLayer; eyes: PetLayer } {
  const colors: Record<string, string> = { ...INK, ...pet.colors };
  const rows = pet.art.trim().split(/\s+/).map((half) => half + [...half].reverse().join(""));
  const isEye = (key: string | undefined) => key === "E" || key === "W";
  const body: Record<string, string> = {}, eyes: Record<string, string> = {};
  rows.forEach((row, y) => [...row].forEach((key, x) => {
    if (key === ".") return;
    const cell = `M${x} ${y}h1v1h-1z`;
    if (isEye(key)) eyes[key] = (eyes[key] ?? "") + cell;
    // Closed, an eye is just its bottom row.
    const under = !isEye(key) ? key : isEye(rows[y + 1]?.[x]) ? pet.lid ?? "B" : "E";
    body[under] = (body[under] ?? "") + cell;
  }));
  const layer = (parts: Record<string, string>) => Object.entries(parts).map(([key, d]) => ({ color: colors[key], d }));
  return { body: layer(body), eyes: layer(eyes) };
}

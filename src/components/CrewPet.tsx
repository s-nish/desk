// A crew's character: its icon, and picking one.

import { Shuffle } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { setCrewIcon, useCrews } from "../crew";
import { PETS, otherPet, petFor, petLayers, type Pet } from "../crewPets";
import { Shell } from "./Modals";
import { ToolLogo } from "./ToolLogo";
import type { Agent } from "../types";

const layers = new Map(PETS.map((p) => [p.id, petLayers(p)]));

/** Just the character. Sharp at multiples of 16. Bobs and blinks while busy. */
export function PetIcon({ pet, size = 16, busy }: { pet: Pet; size?: number; busy?: boolean }) {
  const { body, eyes } = layers.get(pet.id)!;
  return (
    <svg className={"pet" + (busy ? " is-busy" : "")} width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {body.map((p, i) => <path key={i} fill={p.color} d={p.d} />)}
      <g className="pet-eyes">{eyes.map((p, i) => <path key={i} fill={p.color} d={p.d} />)}</g>
    </svg>
  );
}

/** The character on its tile, with its lead's agent in the corner if given. */
export function PetTile({ pet, busy, tool }: { pet: Pet; busy?: boolean; tool?: Agent }) {
  return (
    <span className="pet-tile" style={{ background: pet.tile }} {...(tool ? { role: "img", "aria-label": `${pet.name}, led by ${TOOL_LABEL[tool]}` } : {})}>
      <PetIcon pet={pet} size={32} busy={busy} />
      {tool && <span className="pet-tool"><ToolLogo tool={tool} size={10} /></span>}
    </span>
  );
}

export function PetPicker({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <div className="pet-picker" role="group" aria-label="Icon">
      {PETS.map((p) => (
        <button key={p.id} type="button" className="pet-choice" aria-label={p.name} title={p.name} aria-pressed={p.id === value} onClick={() => onPick(p.id)}><PetTile pet={p} /></button>
      ))}
    </div>
  );
}

export function ShuffleButton({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return <button type="button" className="icon-btn" aria-label="Shuffle icon" title="Shuffle" onClick={() => onPick(otherPet(value))}><Shuffle size={14} /></button>;
}

/** "Change icon" for a crew. Each pick is saved right away. */
export function CrewIconDialog({ leadId }: { leadId: string }) {
  const crew = useCrews((s) => s.crews[leadId]);
  if (!crew) return null;
  const pet = petFor(crew.icon, crew.id ?? crew.leadId);
  const pick = (id: string) => setCrewIcon(leadId, id);
  return (
    <Shell title="Change icon">
      <div className="pet-dialog">
        <PetPicker value={pet.id} onPick={pick} />
        <footer>
          <span>{pet.name}</span>
          <ShuffleButton value={pet.id} onPick={pick} />
          <button type="button" className="btn" onClick={() => useDesk.getState().setModal(null)}>Done</button>
        </footer>
      </div>
    </Shell>
  );
}

// Author: mertaygn, cglrgrkn
import { Cat, Dog, Grid3x3, type LucideProps, Microscope, PawPrint, Target } from "lucide-react-native";
import { speciesKey } from "@/utils/species";

const ICONS = { cat: Cat, dog: Dog, petri: Grid3x3, phantom: Target, tissue: Microscope };

/** Türün çizgi simgesi; bilinmeyen tür pati. Rengi ve boyu içinde durduğu parça verir (`tintIcon`). */
export function SpeciesIcon({ species, ...icon }: { species?: string | null } & LucideProps) {
  const key = speciesKey(species);
  const Icon = key ? ICONS[key] : PawPrint;
  return <Icon {...icon} />;
}

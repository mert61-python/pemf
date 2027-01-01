// Author: mertaygn, cglrgrkn
import { FlaskConical, Grid3x3, Microscope, ScanLine, Target } from "lucide-react-native";
import { speciesKey } from "@/utils/species";

export { SpeciesIcon } from "@/components/domain/SpeciesIcon";

interface IconProps {
  /** Rengi ve boyu içinde durduğu parça verir (`tintIcon`). */
  color?: string;
  size?: number;
}

/** Deneyin / analizin simgesi: kuyu plakası, fantom, tomografi; ayırt edilemeyende deney şişesi. `hint`: modül kimliği, mod ya da örnek adı. */
export function SampleIcon({ hint, ...icon }: { hint?: string | null } & IconProps) {
  const text = (hint ?? "").toLowerCase();
  const Icon = text.includes("petri") ? Grid3x3 : /fantom|phantom/.test(text) ? Target : /kidney|ct\b/.test(text) ? ScanLine : speciesKey(hint) === "tissue" ? Microscope : FlaskConical;
  return <Icon {...icon} />;
}

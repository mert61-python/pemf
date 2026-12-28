// Author: mertaygn, cglrgrkn
import { Cat, Dog, FlaskConical, Grid3x3, PawPrint, ScanLine, Target } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { speciesKind } from "@/utils/species";

interface IconProps {
  /** Rengi ve boyu içinde durduğu parça verir (`tintIcon`). */
  color?: string;
  size?: number;
}

/** Hayvanın türüne göre çizgi simge: kedi, köpek; tanınmayan türde pati. */
export function SpeciesIcon({ species, ...icon }: { species?: string | null } & IconProps) {
  const { t } = useTranslation();
  const kind = speciesKind(t, species);
  const Icon = kind === "cat" ? Cat : kind === "dog" ? Dog : PawPrint;
  return <Icon {...icon} />;
}

/** Deneyin / analizin simgesi: kuyu plakası, fantom, tomografi; ayırt edilemeyende deney şişesi. `hint`: modül kimliği, mod ya da örnek adı. */
export function SampleIcon({ hint, ...icon }: { hint?: string | null } & IconProps) {
  const text = (hint ?? "").toLowerCase();
  const Icon = text.includes("petri") ? Grid3x3 : /fantom|phantom/.test(text) ? Target : /kidney|ct\b/.test(text) ? ScanLine : FlaskConical;
  return <Icon {...icon} />;
}

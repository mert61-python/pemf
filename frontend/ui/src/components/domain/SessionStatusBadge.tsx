// Author: mertaygn, cglrgrkn
import { Activity, Check, TriangleAlert, X } from "lucide-react-native";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { StopSquare } from "@/components/ui/StopSquare";
import { statusEtiketi } from "@/utils/sessionRow";
import { seansDurumTonu, type SeansDurumTonu } from "@/utils/sessionTone";

export interface SessionStatus { session_status?: string; durdurma_nedeni?: string | null; kapanis_nedeni?: string | null }

const LOOK: Record<SeansDurumTonu, [BadgeTone, React.ReactNode]> = {
  iyi: ["good", <Check key="i" />],
  dikkat: ["warn", <TriangleAlert key="i" />],
  gri: ["neutral", <X key="i" />],
  kotu: ["danger", <TriangleAlert key="i" />],
  suruyor: ["neutral", <Activity key="i" />],
};

/**
 * Seansın sonucu (tasarım s. 35): tamamlandı yeşil, elle durdurulan ve iptal sade, yarıda kalan sarı, acil durdurma ve hata kırmızı. Durumu yazı
 * söyler; simge renk ayırt edemeyene yardımcıdır (telefonda yer için çizilmez).
 */
export function SessionStatusBadge({ session, icon = true, testID }: { session: SessionStatus; icon?: boolean; testID?: string }) {
  const status = String(session.session_status ?? "").trim().toLowerCase();
  const [tone, symbol] = status === "stopped" ? (["neutral", <StopSquare key="i" />] as const) : LOOK[seansDurumTonu(status)];
  return (
    <Badge
      label={statusEtiketi(session.session_status, session.durdurma_nedeni, session.kapanis_nedeni)}
      tone={tone}
      icon={icon ? symbol : undefined}
      testID={testID}
    />
  );
}

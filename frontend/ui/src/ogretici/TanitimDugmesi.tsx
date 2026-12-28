// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §1 şart 5 (INC-A-58 (2)) — sayfa başlığındaki "?": o ekranın tanıtım bölümünü yeniden oynatır (dil sorusu SORULMAZ). Ekranın birden
 * çok bölümü varsa ya da hiç yoksa bütün bölümlerin listesi açılır. Gerçek kart sürerken / ACİL DURDUR kilidi ya da teyitsiz durdurma varken
 * kapalı renktedir; dokununca nedenini söyler (tanıtım AÇILMAZ, şart 2). Bölüm yoksa ve tanıtım zaten açıkken çizilmez.
 */
import { CircleHelp } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { IconButton } from "@/components/ui/IconButton";
import { useDesign } from "@/hooks/useDesign";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import { emitToast } from "@/services/toastBridge";
import { colors } from "@/theme/tokens";
import type { RouteKey } from "@/types/domain";

export function TanitimDugmesi({ rota, onListe }: { rota: RouteKey; onListe: () => void }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const d = useDesign();
  if (!o || o.bolumler.length === 0 || o.durum.bolum) return null;
  const engel = o.engel ? engelMetni(t, o.engel) : null;
  const bas = () => {
    if (engel) return emitToast(engel, "info");
    const buEkranin = o.bolumler.filter((b) => b.ekranlar.includes(rota));
    if (buEkranin.length === 1) o.baslat(buEkranin[0].id);
    else onListe();
  };
  return (
    <IconButton label={t("ogretici.liste.dugme")} accessibilityHint={engel ?? undefined} onPress={bas} testID="ogretici-soru">
      <CircleHelp size={d.control.icon + 1} color={engel ? colors.textTertiary : colors.textSecondary} />
    </IconButton>
  );
}

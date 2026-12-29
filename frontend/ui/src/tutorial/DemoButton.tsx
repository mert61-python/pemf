// Author: mertaygn, cglrgrkn
/**
 * [Gösterim kipi] (INC-A-64 (3), senaryo §9; tasarım s. 126) — profil seçim ekranında. Gösterimin ilk adımının profiliyle açılır; bitince / çıkılınca yeniden
 * bu ekrana dönülür (profil SEÇİLMİŞ sayılmaz). Gerçek cihaz sürerken / kilitliyken kapalıdır ve nedenini yazar. Oynatılacak adım yoksa çizilmez.
 */
import { CirclePlay, Play } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode } from "@/context/UserModeContext";
import { useOgreticiCihazi } from "@/tutorial/device";
import { engelMetni } from "@/tutorial/blockText";
import { gosterimBolumu, gosterimIste } from "@/tutorial/demo";
import { useTanitimEngeli } from "@/tutorial/tourCard";
import { installedModes } from "@/services/installedProfiles";

export function DemoButton() {
  const { t } = useTranslation();
  const { setUserMode } = useUserMode();
  const cihaz = useOgreticiCihazi();
  const { gercekSnapshot, snapshot, donanimBelirsiz } = useLiveData();
  const engel = useTanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);
  const gosterim = gosterimBolumu(cihaz, installedModes());
  if (!gosterim) return null;
  return (
    <Notice
      icon={<Play />}
      title={t("ogretici.gosterim.dugme")}
      text={engel ? engelMetni(t, engel) : t("ogretici.gosterim.aciklama")}
      action={
        <Button variant="secondary" icon={<CirclePlay />} label={t("ogretici.gosterim.dugme")} disabled={!!engel} testID="gosterim-kipi"
          onPress={() => {
            gosterimIste();
            setUserMode(gosterim.adimlar[0].profil);
          }} />
      }
    />
  );
}

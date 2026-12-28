// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — Ayarlar → "Dijital ikize canlı kamera görüntüsü" anahtarı. VARSAYILAN KAPALI; cihaz başına
 * (`services/ikizKameraAyari`). Açıkken ve Simülasyon sekmesi görünürken kabin kamerasının canlı görüntüsü dijital ikize aktarılır (kayıt
 * yok; AI Pro kamerayı kullanırken öncelik AI Pro'da). Kart YALNIZ dijital ikiz paketi kuruluyken görünür (paketsiz üründe anlamsız anahtar
 * yok — Simülasyon sekmesi orada DEMA'dır).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { SettingRow } from "@/components/ui/SettingRow";
import { Toggle } from "@/components/ui/Toggle";
import { serviceConfig } from "@/services/config";
import { ikizPaketiVarMi } from "@/services/ikizKoprusu";
import { ikizKameraAyarinaAbone, ikizKameraAyariOku, ikizKameraAyariYaz } from "@/services/ikizKameraAyari";

export function IkizKamerasiKarti() {
  const { t } = useTranslation();
  const [paket, setPaket] = useState(false);
  const [acik, setAcik] = useState<boolean | null>(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    let canli = true;
    const taban = serviceConfig.apiBaseUrl.replace(/\/api\/?$/, "").replace(/\/$/, "");
    void ikizPaketiVarMi(taban).then((v) => {
      if (canli) setPaket(v);
    });
    void ikizKameraAyariOku().then((v) => {
      if (canli) setAcik(v);
    });
    const birak = ikizKameraAyarinaAbone(setAcik);
    return () => {
      canli = false;
      birak();
    };
  }, []);

  if (!paket) return null;

  const degistir = async (deger: boolean) => {
    setHata(!(await ikizKameraAyariYaz(deger)));
  };

  return (
    <Panel title={t("ayarlar.ikizKamerasi.baslik")}>
      <SettingRow title={t("ayarlar.ikizKamerasi.anahtar")} text={t("ayarlar.ikizKamerasi.aciklama")}>
        <Toggle value={acik === true} disabled={acik === null} onChange={(v) => void degistir(v)} label={t("ayarlar.ikizKamerasi.anahtar")} testID="ikiz-kamerasi-anahtar" />
      </SettingRow>
      {hata ? <Notice tone="warn" text={t("ayarlar.ikizKamerasi.hata")} testID="ikiz-kamerasi-hata" /> : null}
    </Panel>
  );
}

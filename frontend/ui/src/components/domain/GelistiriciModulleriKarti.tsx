// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) B3 — Ayarlar → "Geliştirici modülleri" anahtarı (Y299: satılan üründe varsayılan KAPALI; açmak sahip kararı).
 * Kapatınca sunucu etkin modülü BIRAKIR. ACİL DURDUR bu anahtardan BAĞIMSIZ olarak çalışan her modüle gider.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { SettingRow } from "@/components/ui/SettingRow";
import { Toggle } from "@/components/ui/Toggle";
import { modulApi } from "@/services/moduller";

export function GelistiriciModulleriKarti() {
  const { t } = useTranslation();
  const [gorunur, setGorunur] = useState<boolean | null>(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    let canli = true;
    void modulApi.listele().then((r) => {
      if (canli) setGorunur(r.tamam ? r.veri.gorunur : false);
    });
    return () => {
      canli = false;
    };
  }, []);

  const degistir = async (deger: boolean) => {
    const r = await modulApi.gorunurlukYaz(deger);
    setHata(!r.tamam);
    if (r.tamam) setGorunur(r.veri.gorunur);
  };

  return (
    <Panel title={t("ayarlar.gelistiriciModulleri.baslik")}>
      <SettingRow title={t("ayarlar.gelistiriciModulleri.anahtar")} text={t("ayarlar.gelistiriciModulleri.aciklama")}>
        <Toggle value={gorunur === true} disabled={gorunur === null} onChange={(v) => void degistir(v)} label={t("ayarlar.gelistiriciModulleri.anahtar")} testID="gelistirici-modulleri-anahtar" />
      </SettingRow>
      {hata ? <Notice tone="warn" text={t("ayarlar.gelistiriciModulleri.hata")} testID="gelistirici-modulleri-hata" /> : null}
    </Panel>
  );
}

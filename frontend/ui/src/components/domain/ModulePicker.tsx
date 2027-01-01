// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) B3 — Kontrol sekmesi MODÜL SEÇİCİSİ + PANEL YUVASI (Y298 / Y299).
 * =================================================================================
 * - Geliştirici modülleri GİZLİYKEN (varsayılan) ya da hiç modül yokken seçici HİÇ çizilmez; Kontrol sekmesi bugünkü gibi.
 * - "PEMF cihazı (7 bobin)" + her geliştiricinin modülü (kişinin adıyla); bozuk modül (`modul.json` hatası) seçilemez, nedeni yazılır.
 * - Bir anda TEK modül: modül seçilince sunucu sürücüyü AYRI SÜREÇTE başlatır ve kartına bağlanır; "PEMF cihazı" seçilince bırakılır.
 * - Panel yalnız SEÇİLİNCE yüklenir (`modules/registry.ts`, tembel) — açılışı geciktirmez.
 * - Büyük ACİL DURDUR düğmesi bu bileşenin DIŞINDA ve ÖNÜNDE (Kontrol ekranı); modül ona dokunamaz, ACİL DURDUR modüllere de gider.
 */
import { Suspense, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { PANELLER } from "@/modules/registry";
import { modulAdi, modulApi, modulHataMetni, type ModulHata, type ModulListesi } from "@/services/modules";
import { Notice } from "@/components/ui/Notice";
import { Panel as PanelCard } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** `Tabs` anahtarı boş olamaz: "PEMF cihazı" seçimi (modül yok = null) bu adla taşınır; modül kimlikleri küçük harf + rakamdır. */
const PEMF = "PEMF";

export function ModulePicker({ etkin, onSec }: { etkin: string | null; onSec: (kimlik: string | null) => void }) {
  const { t, i18n } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [liste, setListe] = useState<ModulListesi | null>(null);
  const [hata, setHata] = useState<ModulHata | null>(null);
  const [mesgul, setMesgul] = useState(false);

  useEffect(() => {
    let canli = true;
    void modulApi.listele().then((r) => {
      if (!canli || !r.tamam) return;
      setListe(r.veri);
      if (r.veri.gorunur && r.veri.etkin) onSec(r.veri.etkin);
    });
    return () => {
      canli = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Modül yokken seçilecek bir şey de yok: tek düğmeli satır ACİL DURDUR ile sekmelerin arasında yer kaplıyordu.
  if (!liste?.gorunur || liste.moduller.length === 0) return null;

  const sec = async (kimlik: string | null) => {
    if (mesgul || kimlik === etkin) return;
    setMesgul(true);
    const r = kimlik === null ? await modulApi.birak() : await modulApi.sec(kimlik);
    setMesgul(false);
    if (r.tamam) {
      setHata(null);
      onSec(kimlik);
    } else {
      setHata(r.hata);
    }
  };

  return (
    <PanelCard testID="modul-secici">
      <View style={s.line}>
        <Text style={s.title}>{t("kontrol.modul.secici.baslik")}</Text>
        <Tabs
          value={etkin ?? PEMF}
          onChange={(key) => void sec(key === PEMF ? null : key)}
          items={[
            { key: PEMF, label: t("kontrol.modul.secici.pemf"), testID: "modul-sec-pemf" },
            ...liste.moduller.map((m) => ({ key: m.kimlik, label: modulAdi(m, i18n.language), disabled: !!m.hata, testID: `modul-sec-${m.kimlik}` })),
          ]}
        />
      </View>
      {liste.moduller
        .filter((m) => m.hata)
        .map((m) => (
          <Notice key={m.kimlik} tone="warn" text={t("kontrol.modul.secici.bozuk", { kimlik: m.kimlik, hata: m.hata })} testID={`modul-bozuk-${m.kimlik}`} />
        ))}
      {hata && <Notice tone="warn" text={modulHataMetni(t, hata)} testID="modul-secici-hata" />}
    </PanelCard>
  );
}

/** Seçili modülün paneli (tembel yüklenir). Kayıtta paneli olmayan modül için eylem söyleyen metin. */
export function ModulPaneli({ kimlik }: { kimlik: string }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const Panel = PANELLER[kimlik];
  if (!Panel) {
    return (
      <Notice tone="warn" text={t("kontrol.modul.panel.yok")} testID="modul-panel-yok" />
    );
  }
  return (
    <PanelCard testID={`modul-panel-${kimlik}`}>
      <Suspense fallback={<Text style={s.quiet}>{t("kontrol.modul.panel.yukleniyor")}</Text>}>
        <Panel />
      </Suspense>
    </PanelCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: d.space.md },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
  });

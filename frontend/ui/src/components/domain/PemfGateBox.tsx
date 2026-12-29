// Author: mertaygn, cglrgrkn
/**
 * PEMF TÜKETİM KAPISI KUTUSU — hocanın petri v2 / fantom v3 sonucunun bobin sürüşüne ESAS ALINIP ALINAMAYACAĞINI söyler
 * (AI-2, 2026-10-12). Metinler BACKEND'den gelir (`pemf_kapisi`, tek kaynak `backend/ai/src/pemf_ai/cv_common/pemf_gate.py`): gömülü uç ve
 * GPU servisi aynı metni üretir; arayüz kural UYDURMAZ, yalnız gösterir.
 *
 * Gösterilen:
 *  · hüküm — "PEMF girdisi geçerli / geçersiz", fantomda "tespit güvenilir / doğrulanmadı / güvenilir değil";
 *  · kapı geçmezse EYLEM metinleri (ör. "PEMF değerleri geçersiz: plakanın kabindeki konumu bilinmiyor — kabine ArUco koyun
 *    ya da konumu ayarlayın."; `oblique_view` / `low_resolution` / `ring_partial` → "yeniden çekin");
 *  · laboratuvar VARSAYIMLARI (CST kutusu eksen işareti, halka çapı, A1 köşesi, kontrol kuyucuğu yoksa kanser eşikleri).
 * ⚠️ Eski backend `pemf_kapisi` göndermez → bileşen HİÇBİR ŞEY çizmez (çökmez, uydurmaz).
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ban, CircleCheck, TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { fantomKalinligiEksik } from "@/utils/resultHeadline";

export interface PemfKapisi {
  surulebilir?: boolean;
  pemf_gecerli?: boolean;
  nedenler?: string[];
  eylem?: string;
  mesajlar?: { kod: string; metin: string }[];
  varsayimlar?: { kod: string; metin: string }[];
  /** T3 · Y189: KOŞULSUZ kip — `atlanan` nedenler sürüşü KESMEDİ (uyarı olarak gösterilir). Alan yoksa (eski backend) koşullu. */
  kosulsuz?: boolean;
  atlanan?: string[];
}

export function PemfGateBox({
  kapi,
  reliable,
  model,
  kalibrasyonUyarisi,
}: {
  kapi?: PemfKapisi | null;
  reliable?: boolean | null;
  model: "petri" | "fantom";
  /** KD-1 sahip kararı: "kalibre etmeden devam" edildiyse sunucunun KALICI uyarısı (istek dilinde; yoksa satır çizilmez). */
  kalibrasyonUyarisi?: string | null;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  if (!kapi || typeof kapi !== "object") return null;
  const mesajlar = Array.isArray(kapi.mesajlar) ? kapi.mesajlar : [];
  const varsayimlar = Array.isArray(kapi.varsayimlar) ? kapi.varsayimlar : [];
  const gecerli = kapi.pemf_gecerli === true;
  const surulebilir = kapi.surulebilir === true;
  const kosulsuz = kapi.kosulsuz === true;
  const atlanan = new Set(Array.isArray(kapi.atlanan) ? kapi.atlanan : []);
  const uyari = kosulsuz || !surulebilir;
  const dogrulanmadi = reliable === true && fantomKalinligiEksik(kapi);
  const Simge = !surulebilir ? Ban : kosulsuz ? TriangleAlert : CircleCheck;
  return (
    <View testID="pemf-kapisi" accessibilityRole="summary" style={[s.kutu, uyari && s.kutuUyari]}>
      <Simge color={uyari ? colors.warn : colors.good} size={s.simge.width} />
      <View style={s.govde}>
        {/* AII-3.9: başlık kutunun HÜKMÜNÜ söyler — kabin çerçevesi geçerli ama engelleyici neden varsa "geçerli" yazılmaz ("esas alınmaz"
            ile çelişiyordu; göz ilk satırı okur). */}
        <Text style={[s.baslik, surulebilir ? s.iyi : s.uyari]}>
          {surulebilir ? t("ai.pro.kapi.gecerli") : gecerli ? t("ai.pro.kapi.kullanilamaz") : t("ai.pro.kapi.gecersiz")}
        </Text>
        {/* UX-043: tespit güvenilirliği PEMF hükmünden AYRI satırda ("geçersiz · tespit güvenilir" aynı satırda çelişkili okunuyordu). */}
        {model === "fantom" && reliable != null ? (
          <Text testID="pemf-kapisi-tespit" style={[s.baslik, !reliable || dogrulanmadi ? s.uyari : surulebilir ? s.iyi : s.ikincil]}>
            {dogrulanmadi ? t("ai.pro.kapi.tespitDogrulanmadi") : reliable ? t("ai.pro.kapi.tespitGuvenilir") : t("ai.pro.kapi.tespitGuvenilirDegil")}
          </Text>
        ) : null}
        {dogrulanmadi ? <Text testID="pemf-kapisi-kalinlik-girin" style={s.metin}>{t("ai.pro.kapi.tespitKalinlikGirin")}</Text> : null}
        {/* T3 · Y189: koşulsuz sonuç "geçerli" ile karışmasın — kutu bunu AYRICA söyler. */}
        {kosulsuz ? <Text testID="pemf-kapisi-kosulsuz" style={[s.baslik, s.uyari]}>{t("ai.pro.kapi.kosulsuzBaslik")}</Text> : null}
        {!surulebilir ? <Text style={s.metin}>{t("ai.pro.kapi.esasAlinmaz")}</Text> : null}
        {/* Y369: eski Y144 satırı ("canlı E göstergesi / 'dozu en çok belirleyen' açıklaması bu sonuçtan kurulmadı") KALKTI — analiz
            artık canlı E bağlamı ya da EM açıklaması HİÇ kurmaz (hocanın EM doz vekil modelleri silindi). */}
        {mesajlar.map((m) => (
          <Text key={m.kod} testID={`pemf-kapisi-${m.kod}`} style={[s.metin, atlanan.has(m.kod) && s.uyari]}>
            {m.metin}{atlanan.has(m.kod) ? t("ai.pro.kapi.atlandi") : ""}
          </Text>
        ))}
        {kalibrasyonUyarisi ? <Text testID="pemf-kapisi-kalibrasyon-eski" style={[s.metin, s.uyari]}>{kalibrasyonUyarisi}</Text> : null}
        {varsayimlar.map((v) => <Text key={v.kod} testID={`pemf-varsayim-${v.kod}`} style={[s.metin, s.ikincil]}>{v.metin}</Text>)}
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kutu: { flexDirection: "row", gap: d.space.md, padding: d.space.md, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surfaceAlt },
    kutuUyari: { borderColor: colors.warnLine, backgroundColor: colors.warnSoft },
    simge: { width: d.control.icon },
    govde: { flex: 1, gap: d.space.xs },
    baslik: { fontSize: d.type.body, fontWeight: "600" },
    iyi: { color: colors.good },
    uyari: { color: colors.warn },
    ikincil: { color: colors.textSecondary },
    metin: { color: colors.text, fontSize: d.type.small },
  });

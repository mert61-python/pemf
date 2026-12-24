// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — ÖĞRETİCİ KATMANI: mor TANITIM şeridi + karartma (vurgulanan GERÇEK öğe ve her ACİL DURDUR DELİK) + balon
 * (metin · "Şuraya dokunun ↑" · [Benim yerime yap] · [‹ Geri] [Atla] [İleri / Anladım / Bitir]) + DIL-3 dil sorusu + dışarıdan kapanış
 * iletisi. Klavye: Enter = sonraki, Esc = çık (web); Android geri = ‹ Geri. Balon ekran okuyucuya okunur (canlı bölge); düğmeler ≥ 44 px.
 *
 * ÖLÇÜM: web'de DOM'dan (`data-testid` / ACİL DURDUR etiketleri); native'de ölçücü YOK → karartma çizilmez (fail-safe — ACİL DURDUR örtülmez),
 * yalnız şerit + balon. Hedef dokunuşu web'de belge düzeyinde yakalanır (öğe KENDİ işini yapar, sonra sonraki adım).
 */
import { useEffect, useState } from "react";
import { BackHandler, Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";

import { useDilSecimi } from "@/components/domain/DilSecimKarti";
import type { Dil } from "@/i18n/dil";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { balonYeri, karartmaParcalari, kesisir, type Dikdortgen, type Olcum } from "@/ogretici/karartma";
import { BENIM_YERIME_ESIGI } from "@/ogretici/motor";
import { useOgretici } from "@/ogretici/OgreticiContext";
import { tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";

/** Hedef / ACİL DURDUR ölçücüsü (testte sahte verilir). */
export interface HedefOlcucu {
  ekran(): Dikdortgen;
  olc(testID: string): Olcum;
  acilDurdurlar(): Olcum[];
  dokunusDinle(testID: string, f: () => void): () => void;
  bas(testID: string): boolean;
}

/** ACİL DURDUR öğesi mi (etiket TR / EN — kritik metinler iki dilde de bu sözcükleri taşır). */
export function acilDurdurEtiketiMi(etiket: string): boolean {
  const k = etiket.toLocaleLowerCase("tr");
  return k.includes("acil durdur") || etiket.toLowerCase().includes("emergency stop");
}

function dikdortgen(el: Element): Olcum {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

/** Web ölçücüsü — RN-web `testID` → `data-testid`, `accessibilityLabel` → `aria-label`. */
export const webOlcucu: HedefOlcucu = {
  ekran: () => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }),
  olc: (id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    return el ? dikdortgen(el) : undefined;
  },
  acilDurdurlar: () =>
    Array.from(document.querySelectorAll("[data-testid], [aria-label]"))
      .filter((el) => (el.getAttribute("data-testid") ?? "").includes("acil-durdur") || acilDurdurEtiketiMi(el.getAttribute("aria-label") ?? ""))
      .map(dikdortgen),
  dokunusDinle: (id, f) => {
    const dinle = (e: Event) => {
      if ((e.target as Element | null)?.closest?.(`[data-testid="${id}"]`)) setTimeout(f, 0); // öğe önce KENDİ işini yapar
    };
    document.addEventListener("click", dinle, true);
    return () => document.removeEventListener("click", dinle, true);
  },
  bas: (id) => {
    const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    el?.click();
    return !!el;
  },
};

/** Native: konum ölçülemez → karartma YOK (fail-safe), dokunuş / bas yok. */
export const olcucusuz: HedefOlcucu = {
  ekran: () => ({ x: 0, y: 0, w: 0, h: 0 }),
  olc: () => null,
  acilDurdurlar: () => [],
  dokunusDinle: () => () => undefined,
  bas: () => false,
};

/** DIL-3 dil sorusu — seçim Ayarlar'daki AYNI yoldan (`useDilSecimi().sec`: `pemf.dil` + masaüstünde sunucuya), tanıtım geçidi henüz KAPALI. */
function DilSorusu({ onSecildi, onCik }: { onSecildi: () => void; onCik: () => void }) {
  const { t } = useTranslation();
  const { sec } = useDilSecimi();
  const sec_ = async (d: Dil) => {
    await sec(d);
    onSecildi();
  };
  return (
    <View style={styles.balon} testID="ogretici-dil-sorusu" accessibilityLiveRegion="polite">
      <Text style={styles.metin}>{t("ogretici.dil.soru")}</Text>
      <View style={styles.satir}>
        <TouchableOpacity style={styles.ikincil} onPress={onCik} accessibilityRole="button" testID="ogretici-dil-cik">
          <Text style={styles.ikincilYazi}>{t("ogretici.cik")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.birincil} onPress={() => void sec_("tr")} accessibilityRole="button" testID="ogretici-dil-tr">
          <Text style={styles.birincilYazi}>{t("ogretici.dil.tr")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.birincil} onPress={() => void sec_("en")} accessibilityRole="button" testID="ogretici-dil-en">
          <Text style={styles.birincilYazi}>{t("ogretici.dil.en")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const OLCUM_ARALIGI_MS = 400;
const BALON_YUKSEKLIGI = 180;

export function OgreticiKatmani({ olcucu = Platform.OS === "web" ? webOlcucu : olcucusuz }: { olcucu?: HedefOlcucu }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const { width } = useWindowDimensions();
  const dar = width < 600;
  const [olcum, setOlcum] = useState<{ ekran: Dikdortgen; hedef: Olcum; acil: Olcum[] } | null>(null);
  const adim = o?.adim ?? null;
  // INC-A-61 (1): şerit çizili ⟺ tanıtım geçidi AÇIK (depodan okunur, motordan değil). Katman söküldüğü an geçit kapanır.
  const serit = useTanitimDurumu().acik;
  const acik = !!o?.durum.bolum || serit;
  const saglayici = !!o;
  useEffect(() => (saglayici ? tanitimDeposu.seridiBagla() : undefined), [saglayici]);

  // Ölçüm: adım değişince + kısa aralıkla (kaydırma / yerleşim değişir).
  useEffect(() => {
    if (!acik) return undefined;
    const olc = () => setOlcum({ ekran: olcucu.ekran(), hedef: adim?.hedef ? olcucu.olc(adim.hedef) : undefined, acil: olcucu.acilDurdurlar() });
    olc();
    const id = setInterval(olc, OLCUM_ARALIGI_MS);
    return () => clearInterval(id);
  }, [acik, adim, olcucu]);

  // Hedef dokunuşu → sonraki adım.
  const hedefDokundu = o?.hedefDokundu;
  useEffect(() => {
    if (!adim?.hedef || adim.beklenen !== "hedef" || !hedefDokundu) return undefined;
    const h = adim.hedef;
    return olcucu.dokunusDinle(h, () => hedefDokundu(h));
  }, [adim, hedefDokundu, olcucu]);

  // Klavye (web): Enter = sonraki (dokunuş beklemeyen adım), Esc = çık.
  const ileri = o?.ileri;
  const cik = o?.cik;
  useEffect(() => {
    if (!acik || Platform.OS !== "web" || !ileri || !cik) return undefined;
    const tus = (e: KeyboardEvent) => {
      if (e.key === "Escape") cik();
      else if (e.key === "Enter" && adim && adim.beklenen !== "hedef") ileri();
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, [acik, adim, ileri, cik]);

  // Android geri = ‹ Geri; dil sorusunda geri gidecek adım yok → çık.
  const geri = o?.durum.dilSorusu ? cik : o?.geri;
  useEffect(() => {
    if (!acik || !geri) return undefined;
    const abone = BackHandler.addEventListener("hardwareBackPress", () => {
      geri();
      return true;
    });
    return () => abone.remove();
  }, [acik, geri]);

  if (!o) return null;

  if (!acik) {
    if (!o.kapanis) return null;
    return (
      <View style={styles.kapanisKap} pointerEvents="box-none" testID="ogretici-kapanis-iletisi">
        <View style={styles.balon} accessibilityLiveRegion="assertive">
          <Text style={styles.metin}>{o.kapanis === "acilDurdur" ? t("ogretici.kapanis.acilDurdur") : t("ogretici.kapanis.gercekKart")}</Text>
          <TouchableOpacity style={styles.birincil} onPress={o.kapanisiOkundu} accessibilityRole="button" testID="ogretici-kapanis-tamam">
            <Text style={styles.birincilYazi}>{t("ogretici.kapanis.tamam")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // Dil sorusunda adım (hedef) yok → karartma da yok (karartmaParcalari hedefsiz null döner).
  const parcalar = olcum ? karartmaParcalari(olcum.ekran, olcum.hedef, olcum.acil) : null;
  const hedef = olcum?.hedef ?? null;
  const ekran = olcum?.ekran ?? { x: 0, y: 0, w: width, h: 0 };
  let ust = balonYeri(ekran, hedef, BALON_YUKSEKLIGI, dar).ust;
  const balonKutusu = { x: ekran.x, y: ust, w: ekran.w, h: BALON_YUKSEKLIGI };
  if ((olcum?.acil ?? []).some((a) => a && kesisir(a, balonKutusu))) ust = 56; // balon ACİL DURDUR'un üstüne binmez
  const toplam = o.durum.bolum?.adimlar.length ?? 0;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="ogretici-katmani">
      {(parcalar ?? []).map((p, i) => (
        // Dokunuşu YAKALAYAN karartma (düğme değil — boyutu deliğe göre; dokunma hedefi tabanı UYGULANMAZ, uygulanırsa ACİL DURDUR deliği daralır).
        <View key={i} testID="ogretici-karartma" accessible={false} onStartShouldSetResponder={() => true} onResponderRelease={o.yanlis}
          style={[styles.karartma, { left: p.x, top: p.y, width: p.w, height: p.h }]} />
      ))}
      {hedef && parcalar ? (
        <View pointerEvents="none" testID="ogretici-vurgu"
          style={[styles.vurgu, { left: hedef.x - 4, top: hedef.y - 4, width: hedef.w + 8, height: hedef.h + 8 }]} />
      ) : null}
      {serit ? (
        <View style={styles.serit} pointerEvents="box-none" testID="ogretici-tanitim-seridi">
          <Text style={styles.seritYazi}>{t("ogretici.serit")}</Text>
          <TouchableOpacity style={styles.seritDugme} onPress={o.cik} accessibilityRole="button" testID="ogretici-cik">
            <Text style={styles.seritDugmeYazi}>{t("ogretici.cik")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={[styles.balonKap, { top: ust }]} pointerEvents="box-none">
        {o.durum.dilSorusu ? (
          <DilSorusu onSecildi={o.dilSecildi} onCik={o.cik} />
        ) : adim ? (
          <View style={styles.balon} testID="ogretici-balon" accessibilityLiveRegion="polite">
            <Text style={styles.sayac}>{t("ogretici.adimSayaci", { n: o.durum.adim + 1, toplam })}</Text>
            <Text style={styles.metin} testID="ogretici-balon-metni">{adim.metin()}</Text>
            {o.durum.yanlis > 0 ? <Text style={styles.uyari} testID="ogretici-suraya">{t("ogretici.surayaDokunun")}</Text> : null}
            <View style={styles.satir}>
              {o.durum.adim > 0 ? (
                <TouchableOpacity style={styles.ikincil} onPress={o.geri} accessibilityRole="button" testID="ogretici-geri">
                  <Text style={styles.ikincilYazi}>{t("ogretici.geri")}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.ikincil} onPress={o.atla} accessibilityRole="button" testID="ogretici-atla">
                <Text style={styles.ikincilYazi}>{t("ogretici.atla")}</Text>
              </TouchableOpacity>
              {adim.beklenen === "hedef" ? (
                o.durum.yanlis >= BENIM_YERIME_ESIGI && adim.hedef ? (
                  <TouchableOpacity style={styles.birincil} accessibilityRole="button" testID="ogretici-benim-yerime"
                    onPress={() => {
                      if (adim.hedef && olcucu.bas(adim.hedef)) return; // web: öğe kendi işini yapar, dokunuş dinleyicisi ilerletir
                      o.hedefDokundu(adim.hedef!);
                    }}>
                    <Text style={styles.birincilYazi}>{t("ogretici.benimYerimeYap")}</Text>
                  </TouchableOpacity>
                ) : null
              ) : (
                <TouchableOpacity style={styles.birincil} onPress={o.ileri} accessibilityRole="button" testID="ogretici-ileri">
                  <Text style={styles.birincilYazi}>
                    {o.durum.adim >= toplam - 1 ? t("ogretici.bitir") : adim.beklenen === "anladim" ? t("ogretici.anladim") : t("ogretici.ileri")}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const MOR = "#6d28d9";
const styles = StyleSheet.create({
  karartma: { position: "absolute", backgroundColor: "rgba(2, 6, 23, 0.72)" },
  vurgu: { position: "absolute", borderWidth: 3, borderColor: "#facc15", borderRadius: radius.md },
  serit: {
    position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: MOR,
  },
  seritYazi: { flex: 1, minWidth: 160, color: colors.white, fontSize: typography.body, fontWeight: "800" },
  seritDugme: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.white },
  seritDugmeYazi: { color: colors.white, fontSize: typography.body, fontWeight: "700" },
  balonKap: { position: "absolute", left: spacing.md, right: spacing.md, alignItems: "center" },
  balon: {
    width: "100%", maxWidth: 520, gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.panel,
    borderWidth: 2, borderColor: MOR,
  },
  kapanisKap: { position: "absolute", left: spacing.md, right: spacing.md, top: 56, alignItems: "center" },
  sayac: { color: colors.textSubtle, fontSize: typography.small, fontWeight: "700" },
  metin: { color: colors.text, fontSize: typography.body, lineHeight: 22 },
  uyari: { color: colors.warning, fontSize: typography.body, fontWeight: "700" },
  satir: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "flex-end" },
  birincil: { minHeight: touch.min, minWidth: touch.min, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: MOR },
  birincilYazi: { color: colors.white, fontSize: typography.body, fontWeight: "800" },
  ikincil: {
    minHeight: touch.min, minWidth: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1,
    borderColor: colors.border,
  },
  ikincilYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
});

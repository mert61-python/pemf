// Author: mertaygn, cglrgrkn
/**
 * KK1 (istem 65, sahip Y323 "kalibrasyon kabine ait"; YG2: "makineye özel olmamalı") — kabin kalibrasyonunu BAŞKA BİLGİSAYARA TAŞIMA +
 * kabin kimliği. Kabin kalibrasyonu kartının içinde (araştırma profili; masaüstü + tarayıcı — dosya seçme / indirme yalnız web yüzeyinde).
 *
 * - "Dışa aktar": sunucu TEK zip üretir (dosyalar bayt bayt + sha256 künyesi). Masaüstünde (sunucu bu bilgisayarda) dosyayı SUNUCU
 *   masaüstüne yazar ve geri okuyup doğrular (WebView2'de `<a download>` sessizce ölebiliyor — D2.E01); tarayıcıda zip iner.
 * - "İçe aktar": zip seçilir → sunucu DOĞRULAR (diske yazmaz) → özet (kalibrasyonlar, tarihleri, kabin kimliği, değişecek dosyalar) →
 *   kullanıcı onaylar → sunucu yeniden doğrular, önce yedekler, atomik yazar. Kimlik FARKLIYSA ayrıca açık onay (anahtar) şart.
 * - Kabin kimliği durumu (aynı / farklı / bilinmiyor / kimliksiz) + farklıda "Aynı kabin — onaylıyorum" (sunucu onayı denetim izine yazar;
 *   onaya kadar AI Pro alan sürüşü sunucuda kapalı). Kurallar / metinlerin nedenleri SUNUCUDAN; arayüz yalnız gösterir.
 * ACİL DURDUR bu bileşene bağlı DEĞİL; bobin sürmez.
 */
import { useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiPost } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import { tarihSaatMetni } from "@/utils/tarihBicimi";

export interface KabinKimligiDurumu {
  durum: "ayni" | "farkli" | "bilinmiyor" | "kimliksiz" | string;
  kalibrasyon: string | null;
  bagli: string | null;
  onaylandi: boolean;
  uyari?: string | null;
}
export interface AlanKalibrasyonuDurumu {
  var: boolean;
  gecerli: boolean;
  hata?: string | null;
  kimlik?: string;
}
interface PaketOzeti {
  alan: { var: boolean; kimlik?: string };
  duzlem: { var: boolean; tarih?: string | null };
  /** KK1b: isteğe bağlı FK tezgâh planı (`sensor_noktalari.json`); sayı = ürünün okuyucusunun kullanabildiği hazır nokta. */
  plan?: { var: boolean; noktaSayisi?: number };
  paket: { olusturma?: string | null; uygulamaSurumu?: string | null; kabinKimligi?: { deger: string } | null };
  dosyalar: { ad: string; boyut: number; mevcutVar: boolean; mevcutAyni: boolean }[];
  degismeyecek: string[];
  kimlik: { durum: string; paket: { deger: string } | null; bagli: { deger: string } | null };
  onayGerekli: boolean;
}

type Mesgul = "disa" | "incele" | "ice" | "kimlik" | null;

/** INC-D-4 (UX-077): paket tarihleri uygulamanın TEK biçimiyle (TR "21.12.2026 23:22" · EN "21/12/2026 23:22"; boş "—"). */
const tarihMetni = tarihSaatMetni;
const kb = (n: number) => String(Math.max(1, Math.round(n / 1024)));

/** Seçilen dosya → base64 (tarayıcı; `btoa` ikili dizgi ister). */
async function dosyaB64(f: File): Promise<string> {
  const buf = new Uint8Array(await f.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
  return btoa(s);
}

/** base64 zip → tarayıcı indirmesi (Blob + `<a download>`; CSP `blob:` izinli — hafıza `pemf-csp-blob-fetch-tuzagi`). */
function tarayiciyaIndir(b64: string, ad: string): void {
  const ham = atob(b64);
  const buf = new Uint8Array(ham.length);
  for (let i = 0; i < ham.length; i++) buf[i] = ham.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([buf], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function KabinKalibrasyonPaketi({
  alan,
  kimlik,
  kilitli = false,
  onDurum,
}: {
  alan?: AlanKalibrasyonuDurumu | null;
  kimlik?: KabinKimligiDurumu | null;
  kilitli?: boolean;
  onDurum: (d: unknown) => void;
}) {
  const { t } = useTranslation();
  const [mesgul, setMesgul] = useState<Mesgul>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [paket, setPaket] = useState<{ b64: string; ozet: PaketOzeti } | null>(null);
  const [kimlikOnay, setKimlikOnay] = useState(false);

  if (Platform.OS !== "web") return null; // dosya seçme / indirme yalnız masaüstü + tarayıcıda (telefon: kalibrasyon bilgisayardan taşınır)

  const hataYakala = (_s: number, detail: string | undefined, govde: unknown) => {
    const d = (govde as { detail?: unknown } | null)?.detail;
    if (d && typeof d === "object") setMesaj((d as { mesaj?: string }).mesaj ?? t("ai.kalibrasyon.paket.hata"));
    else setMesaj(typeof d === "string" ? d : detail ?? t("ai.kalibrasyon.paket.hata"));
  };
  const istek = async <T,>(tur: Mesgul, yol: string, govde: unknown) => {
    setMesgul(tur);
    setMesaj(null);
    try {
      return await apiPost<T | null>(yol, govde, null, { timeoutMs: AI_TIMEOUT_MS, silent: true, onHttpError: hataYakala });
    } finally {
      setMesgul(null);
    }
  };

  const disaAktar = async () => {
    const yerel = backendBuMakinede();
    const r = await istek<{ yol?: string; filename?: string; data_b64?: string }>(
      "disa",
      "/ai/pro/kalibrasyon/paket/disa-aktar",
      yerel ? { kaydet: true } : {},
    );
    if (!r) return;
    if (yerel) {
      setMesaj(r.yol ? t("ai.kalibrasyon.paket.kaydedildi", { yol: r.yol }) : t("ai.kalibrasyon.paket.kaydedilemedi"));
      return;
    }
    if (!r.data_b64) {
      setMesaj(t("ai.kalibrasyon.paket.kaydedilemedi")); // içerik yok → "başlatıldı" YALAN söylemez
      return;
    }
    const ad = r.filename || "PEMF-kabin-kalibrasyonu.zip";
    try {
      tarayiciyaIndir(r.data_b64, ad);
      setMesaj(t("ai.kalibrasyon.paket.indirmeBasladi", { ad }));
    } catch {
      setMesaj(t("ai.kalibrasyon.paket.kaydedilemedi"));
    }
  };

  const dosyaSec = () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".zip,application/zip";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      let b64: string;
      try {
        b64 = await dosyaB64(f);
      } catch {
        setMesaj(t("ai.kalibrasyon.paket.okunamadi"));
        return;
      }
      setPaket(null);
      setKimlikOnay(false);
      const r = await istek<{ ozet: PaketOzeti }>("incele", "/ai/pro/kalibrasyon/paket/incele", { paketB64: b64 });
      if (r?.ozet) setPaket({ b64, ozet: r.ozet });
    };
    inp.click();
  };

  const iceAktar = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Onayla düğmesi paket yokken çizilmez ve kimlik onayı gerekirken pasif */
    if (!paket || (paket.ozet.onayGerekli && !kimlikOnay)) return;
    const r = await istek<{ durum: unknown; yedek: string | null }>("ice", "/ai/pro/kalibrasyon/paket/ice-aktar", {
      paketB64: paket.b64,
      onay: true,
      kimlikUyusmazliginiOnayla: kimlikOnay,
    });
    if (!r?.durum) return;
    onDurum(r.durum);
    setPaket(null);
    setMesaj(r.yedek ? t("ai.kalibrasyon.paket.iceAktarildi", { yedek: r.yedek }) : t("ai.kalibrasyon.paket.iceAktarildiYedeksiz"));
  };

  const kimlikOnayla = async () => {
    const r = await istek<{ durum: unknown }>("kimlik", "/ai/pro/kalibrasyon/kimlik-onayla", {});
    if (r?.durum) onDurum(r.durum);
  };

  const oz = paket?.ozet;
  const dosyaSatiri = (d: PaketOzeti["dosyalar"][number]) => {
    const p = { ad: d.ad, kb: kb(d.boyut) };
    if (!d.mevcutVar) return t("ai.kalibrasyon.paket.dosyaYeni", p);
    return d.mevcutAyni ? t("ai.kalibrasyon.paket.dosyaAyni", p) : t("ai.kalibrasyon.paket.dosyaDegisecek", p);
  };

  return (
    <View style={styles.kutu} testID="kabin-kalibrasyonu-paket">
      <Text style={styles.altBaslik}>{t("ai.kalibrasyon.paket.baslik")}</Text>
      <Text style={styles.not}>{t("ai.kalibrasyon.paket.aciklama")}</Text>
      {alan ? (
        <Text style={[styles.durum, !alan.gecerli && styles.uyari]} testID="kabin-kalibrasyonu-alan">
          {alan.gecerli
            ? t("ai.kalibrasyon.alan.var", { kimlik: alan.kimlik ?? "—" })
            : alan.var
              ? t("ai.kalibrasyon.alan.bozuk", { kod: alan.hata ?? "—" })
              : t("ai.kalibrasyon.alan.yok")}
        </Text>
      ) : null}
      {kimlik ? <KimlikSatiri k={kimlik} /> : null}
      {kimlik?.durum === "farkli" && !kimlik.onaylandi ? (
        <TouchableOpacity
          style={[styles.dugme, styles.ikincil, (kilitli || mesgul !== null) && styles.kilitli]}
          onPress={() => void kimlikOnayla()}
          disabled={kilitli || mesgul !== null}
          accessibilityRole="button"
          testID="kabin-kalibrasyonu-kimlik-onayla"
        >
          <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.kimlik.onayla")}</Text>
        </TouchableOpacity>
      ) : null}
      <View style={styles.satir}>
        <TouchableOpacity
          style={[styles.dugme, styles.ikincil, mesgul !== null && styles.kilitli]}
          onPress={() => void disaAktar()}
          disabled={mesgul !== null}
          accessibilityRole="button"
          testID="kabin-kalibrasyonu-disa-aktar"
        >
          <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.paket.disaAktar")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.dugme, styles.ikincil, (kilitli || mesgul !== null) && styles.kilitli]}
          onPress={dosyaSec}
          disabled={kilitli || mesgul !== null}
          accessibilityRole="button"
          testID="kabin-kalibrasyonu-ice-aktar"
        >
          <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.paket.iceAktar")}</Text>
        </TouchableOpacity>
        {mesgul !== null ? (
          <View style={styles.satir} testID="kabin-kalibrasyonu-paket-mesgul">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.not}>
              {mesgul === "disa" ? t("ai.kalibrasyon.paket.hazirlaniyor") : t("ai.kalibrasyon.paket.inceleniyor")}
            </Text>
          </View>
        ) : null}
      </View>
      {oz ? (
        <View style={styles.ozet} testID="kabin-kalibrasyonu-paket-ozet">
          <Text style={styles.altBaslik}>{t("ai.kalibrasyon.paket.ozetBaslik")}</Text>
          <Text style={styles.durum}>
            {t("ai.kalibrasyon.paket.ozetPaket", { tarih: tarihMetni(oz.paket.olusturma), surum: oz.paket.uygulamaSurumu || "—" })}
          </Text>
          {oz.alan.var ? <Text style={styles.durum}>{t("ai.kalibrasyon.paket.ozetAlan", { kimlik: oz.alan.kimlik ?? "—" })}</Text> : null}
          {oz.duzlem.var ? (
            <Text style={styles.durum}>{t("ai.kalibrasyon.paket.ozetDuzlem", { tarih: tarihMetni(oz.duzlem.tarih) })}</Text>
          ) : null}
          {oz.plan?.var ? (
            <Text style={styles.durum} testID="kabin-kalibrasyonu-paket-plan">
              {t("ai.kalibrasyon.paket.ozetPlan", { count: oz.plan.noktaSayisi ?? 0 })}
            </Text>
          ) : null}
          <Text style={styles.durum} testID="kabin-kalibrasyonu-paket-kabin">
            {oz.paket.kabinKimligi
              ? t("ai.kalibrasyon.paket.ozetKabin", { deger: oz.paket.kabinKimligi.deger })
              : t("ai.kalibrasyon.paket.ozetKabinYok")}
          </Text>
          {oz.dosyalar.map((d) => (
            <Text key={d.ad} style={styles.not} testID={`kabin-kalibrasyonu-paket-dosya-${d.ad}`}>
              {dosyaSatiri(d)}
            </Text>
          ))}
          {oz.degismeyecek.length > 0 ? (
            <Text style={styles.not}>{t("ai.kalibrasyon.paket.degismeyecek", { adlar: oz.degismeyecek.join(", ") })}</Text>
          ) : null}
          {oz.onayGerekli ? (
            <>
              <Text style={[styles.durum, styles.uyari]} testID="kabin-kalibrasyonu-paket-kimlik-uyari">
                {t("ai.kalibrasyon.kimlik.farkli", { kal: oz.kimlik.paket?.deger ?? "—", bagli: oz.kimlik.bagli?.deger ?? "—" })}
              </Text>
              <View style={styles.satir}>
                <Switch value={kimlikOnay} onValueChange={setKimlikOnay} testID="kabin-kalibrasyonu-paket-kimlik-onay" />
                <Text style={[styles.not, styles.uyari]}>{t("ai.kalibrasyon.paket.kimlikOnay")}</Text>
              </View>
            </>
          ) : null}
          <View style={styles.satir}>
            <TouchableOpacity
              style={[styles.dugme, (kilitli || mesgul !== null || (oz.onayGerekli && !kimlikOnay)) && styles.kilitli]}
              onPress={() => void iceAktar()}
              disabled={kilitli || mesgul !== null || (oz.onayGerekli && !kimlikOnay)}
              accessibilityRole="button"
              testID="kabin-kalibrasyonu-paket-onayla"
            >
              <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.paket.onayla")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.dugme, styles.ikincil]}
              onPress={() => setPaket(null)}
              accessibilityRole="button"
              testID="kabin-kalibrasyonu-paket-vazgec"
            >
              <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ortak.vazgec")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {mesaj ? (
        <Text style={styles.durum} testID="kabin-kalibrasyonu-paket-mesaj">
          {mesaj}
        </Text>
      ) : null}
    </View>
  );
}

function KimlikSatiri({ k }: { k: KabinKimligiDurumu }) {
  const { t } = useTranslation();
  const deger = k.kalibrasyon ?? "—";
  if (k.durum === "farkli") {
    return k.onaylandi ? (
      <Text style={[styles.durum, styles.dikkat]} testID="kabin-kalibrasyonu-kimlik">
        {t("ai.kalibrasyon.kimlik.onaylandi", { bagli: k.bagli ?? "—" })}
      </Text>
    ) : (
      <Text style={[styles.durum, styles.uyari]} testID="kabin-kalibrasyonu-kimlik">
        {t("ai.kalibrasyon.kimlik.farkli", { kal: deger, bagli: k.bagli ?? "—" })}
      </Text>
    );
  }
  return (
    <Text style={styles.not} testID="kabin-kalibrasyonu-kimlik">
      {k.durum === "ayni"
        ? t("ai.kalibrasyon.kimlik.ayni", { deger })
        : k.durum === "bilinmiyor"
          ? t("ai.kalibrasyon.kimlik.bilinmiyor", { deger })
          : t("ai.kalibrasyon.kimlik.kimliksiz")}
    </Text>
  );
}

const styles = StyleSheet.create({
  kutu: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  ozet: { gap: spacing.xs, padding: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  altBaslik: { fontSize: typography.small, fontWeight: "700", color: colors.text },
  not: { fontSize: typography.small, color: colors.textMuted },
  durum: { fontSize: typography.small, color: colors.text },
  uyari: { color: colors.danger },
  dikkat: { color: colors.warning },
  dugme: {
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  ikincil: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.primary },
  ikincilMetin: { color: colors.primary },
  dugmeMetni: { color: "#fff", fontWeight: "700", fontSize: typography.small },
  kilitli: { opacity: 0.5 },
});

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
import { ActivityIndicator, Platform, StyleSheet, Switch, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Download, Upload } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiPost } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendPlace";
import { tarihSaatMetni } from "@/utils/dateFormat";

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

export function CabinCalibrationPack({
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
  const s = useDesignStyles(createStyles);
  const [mesgul, setMesgul] = useState<Mesgul>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  /** Son iş özetin düğmesinden mi başladı: ileti basılan düğmenin hemen üstünde durur, pencerenin görünmeyen dibinde değil (YE-9). */
  const [ozetten, setOzetten] = useState(false);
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
    setOzetten(tur === "ice");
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
        setOzetten(false);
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
  const ileti = mesaj ? <Text style={s.status} testID="kabin-kalibrasyonu-paket-mesaj">{mesaj}</Text> : null;
  const dosyaSatiri = (d: PaketOzeti["dosyalar"][number]) => {
    const p = { ad: d.ad, kb: kb(d.boyut) };
    if (!d.mevcutVar) return t("ai.kalibrasyon.paket.dosyaYeni", p);
    return d.mevcutAyni ? t("ai.kalibrasyon.paket.dosyaAyni", p) : t("ai.kalibrasyon.paket.dosyaDegisecek", p);
  };

  return (
    <Section title={t("ai.kalibrasyon.paket.baslik")} hint={t("ai.kalibrasyon.paket.aciklama")} testID="kabin-kalibrasyonu-paket">
      {alan ? (
        <Text style={[s.status, !alan.gecerli && s.bad]} testID="kabin-kalibrasyonu-alan">
          {alan.gecerli
            ? t("ai.kalibrasyon.alan.var", { kimlik: alan.kimlik ?? "—" })
            : alan.var
              ? t("ai.kalibrasyon.alan.bozuk", { kod: alan.hata ?? "—" })
              : t("ai.kalibrasyon.alan.yok")}
        </Text>
      ) : null}
      {kimlik ? <KimlikSatiri k={kimlik} /> : null}
      {kimlik?.durum === "farkli" && !kimlik.onaylandi ? (
        <Button variant="secondary" label={t("ai.kalibrasyon.kimlik.onayla")} onPress={() => void kimlikOnayla()} disabled={kilitli || mesgul !== null} testID="kabin-kalibrasyonu-kimlik-onayla" />
      ) : null}
      {oz && ozetten ? null : ileti}
      <View style={s.row}>
        <Button variant="secondary" icon={<Download />} label={t("ai.kalibrasyon.paket.disaAktar")} onPress={() => void disaAktar()} disabled={mesgul !== null} testID="kabin-kalibrasyonu-disa-aktar" />
        <Button variant="secondary" icon={<Upload />} label={t("ai.kalibrasyon.paket.iceAktar")} onPress={dosyaSec} disabled={kilitli || mesgul !== null} testID="kabin-kalibrasyonu-ice-aktar" />
        {mesgul !== null ? (
          <View style={s.row} testID="kabin-kalibrasyonu-paket-mesgul">
            <ActivityIndicator color={colors.accent} />
            <Text style={s.note}>
              {mesgul === "disa" ? t("ai.kalibrasyon.paket.hazirlaniyor") : t("ai.kalibrasyon.paket.inceleniyor")}
            </Text>
          </View>
        ) : null}
      </View>
      {oz ? (
        <View style={s.summary} testID="kabin-kalibrasyonu-paket-ozet">
          <Text style={s.title}>{t("ai.kalibrasyon.paket.ozetBaslik")}</Text>
          <Text style={s.status}>
            {t("ai.kalibrasyon.paket.ozetPaket", { tarih: tarihMetni(oz.paket.olusturma), surum: oz.paket.uygulamaSurumu || "—" })}
          </Text>
          {oz.alan.var ? <Text style={s.status}>{t("ai.kalibrasyon.paket.ozetAlan", { kimlik: oz.alan.kimlik ?? "—" })}</Text> : null}
          {oz.duzlem.var ? (
            <Text style={s.status}>{t("ai.kalibrasyon.paket.ozetDuzlem", { tarih: tarihMetni(oz.duzlem.tarih) })}</Text>
          ) : null}
          {oz.plan?.var ? (
            <Text style={s.status} testID="kabin-kalibrasyonu-paket-plan">
              {t("ai.kalibrasyon.paket.ozetPlan", { count: oz.plan.noktaSayisi ?? 0 })}
            </Text>
          ) : null}
          <Text style={s.status} testID="kabin-kalibrasyonu-paket-kabin">
            {oz.paket.kabinKimligi
              ? t("ai.kalibrasyon.paket.ozetKabin", { deger: oz.paket.kabinKimligi.deger })
              : t("ai.kalibrasyon.paket.ozetKabinYok")}
          </Text>
          {oz.dosyalar.map((d) => (
            <Text key={d.ad} style={s.note} testID={`kabin-kalibrasyonu-paket-dosya-${d.ad}`}>
              {dosyaSatiri(d)}
            </Text>
          ))}
          {oz.degismeyecek.length > 0 ? (
            <Text style={s.note}>{t("ai.kalibrasyon.paket.degismeyecek", { adlar: oz.degismeyecek.join(", ") })}</Text>
          ) : null}
          {oz.onayGerekli ? (
            <>
              <Text style={[s.status, s.bad]} testID="kabin-kalibrasyonu-paket-kimlik-uyari">
                {t("ai.kalibrasyon.kimlik.farkli", { kal: oz.kimlik.paket?.deger ?? "—", bagli: oz.kimlik.bagli?.deger ?? "—" })}
              </Text>
              <View style={s.row}>
                <Switch value={kimlikOnay} onValueChange={setKimlikOnay} testID="kabin-kalibrasyonu-paket-kimlik-onay" />
                <Text style={[s.note, s.bad]}>{t("ai.kalibrasyon.paket.kimlikOnay")}</Text>
              </View>
            </>
          ) : null}
          {ozetten ? ileti : null}
          <View style={s.row}>
            <Button label={t("ai.kalibrasyon.paket.onayla")} onPress={() => void iceAktar()} disabled={kilitli || mesgul !== null || (oz.onayGerekli && !kimlikOnay)} testID="kabin-kalibrasyonu-paket-onayla" />
            <Button variant="secondary" label={t("ortak.vazgec")} onPress={() => setPaket(null)} testID="kabin-kalibrasyonu-paket-vazgec" />
          </View>
        </View>
      ) : null}
    </Section>
  );
}

function KimlikSatiri({ k }: { k: KabinKimligiDurumu }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const deger = k.kalibrasyon ?? "—";
  if (k.durum === "farkli") {
    return k.onaylandi ? (
      <Text style={[s.status, s.warn]} testID="kabin-kalibrasyonu-kimlik">
        {t("ai.kalibrasyon.kimlik.onaylandi", { bagli: k.bagli ?? "—" })}
      </Text>
    ) : (
      <Text style={[s.status, s.bad]} testID="kabin-kalibrasyonu-kimlik">
        {t("ai.kalibrasyon.kimlik.farkli", { kal: deger, bagli: k.bagli ?? "—" })}
      </Text>
    );
  }
  return (
    <Text style={s.note} testID="kabin-kalibrasyonu-kimlik">
      {k.durum === "ayni"
        ? t("ai.kalibrasyon.kimlik.ayni", { deger })
        : k.durum === "bilinmiyor"
          ? t("ai.kalibrasyon.kimlik.bilinmiyor", { deger })
          : t("ai.kalibrasyon.kimlik.kimliksiz")}
    </Text>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    summary: { gap: d.space.sm, paddingTop: d.space.md, borderTopWidth: 1, borderTopColor: colors.line },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    note: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    status: { flexShrink: 1, color: colors.text, fontSize: d.type.body },
    bad: { color: colors.dangerText },
    warn: { color: colors.warn },
  });

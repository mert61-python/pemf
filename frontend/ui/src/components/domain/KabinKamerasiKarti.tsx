/**
 * "Kabin kamerası" bölümü (T2D-2 · Tezgâh-2 #3; T3 · Y190 sahip 2026-10-24: "kamera seçimi de burada olmalı, ayarlar içinde değil")
 * — petri / fantom analiz panelinde ve AI Pro panelinde, YALNIZ backend bu makinedeyken (`kabinKamerasiKullanilir`; kamera backend'in
 * makinesine bağlı). Ayarlar'dan KALKTI. `kilitli` (canlı kamera / hazırlık / seans kamerayı tutarken): tarama ve seçim yapılmaz.
 *
 * AI Pro önizlemesi / seansı, petri / fantom "Fotoğraf Çek" ve "Canlı Kamera" kamerayı sabit "0 numara" ile değil buradaki seçimle
 * açar (dizüstünde 0 = dahili kamera).
 * Seçim cihazda saklanır (`/settings/kabin-kamerasi`, hesaptan / profilden bağımsız); seçim yoksa AI Pro kamerası açılmaz ve kart
 * bunu eylem söyleyerek gösterir. OpenCV kamera adı vermediği için tarama her kameradan küçük bir önizleme getirir — kullanıcı kabin
 * kamerasını görüntüden tanır. Tarama yalnız düğmeyle (kamera ışığı kısa yanar); hata iletisi sunucudan (eylem söyler).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Camera } from "lucide-react-native";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { apiGet, apiPost, KAMERA_TIMEOUT_MS } from "@/services/apiClient";
// T3 · Y190: bölüm AI Pro panelinde de çizilir; panel ToastProvider gerektirmez → bildirim köprüden (sağlayıcı yoksa sessiz;
// seçimin kendisi bölümdeki "Seçili kamera" satırında zaten görünür).
import { emitToast } from "@/services/toastBridge";

interface Secim {
  indeks: number;
  kaynak?: "ayar" | "ortam";
  /** KD-2: kamera kimliği (Windows adı + VID/PID) — seçim buna bağlı; MSMF sırası değişse de aynı kamera açılır. */
  kimlik?: { ad?: string | null; vidpid?: string | null } | null;
}
/** AP-23: seçili kamera bugün takılı mı (sunucu, aygıt listesinden; kamera açılmaz) + güncel indeks. Yoksa / null = bilinmiyor. */
interface Baglanti {
  bagli?: boolean | null;
  guncelIndeks?: number | null;
}
/** TE-5: kabin kamerasının odak durumu (kamera bu açılışta en az bir kez açıldıysa; `kip` null → bilinmiyor, satır yok). */
interface OdakDurumu {
  kip: "sabit" | "otomatik" | null;
  deger?: number | null;
  neden?: "desteklenmiyor" | "net_degil" | null;
}
/** TE-5 (GEÇ GELEN VERİ): odak durumu kamera AÇILINCA belli olur — kamera başka bölümde tutulurken (`kilitli`) bu aralıkla yeniden okunur. */
export const ODAK_YOKLAMA_MS = 5000;
interface Aday {
  indeks: number;
  ad?: string | null;
  vidpid?: string | null;
  genislik: number;
  yukseklik: number;
  onizleme: string | null;
}

/**
 * INC-B-24 (c) (erken inceleme B:G5b-3b DG-3 · PUI-5, Y660 — GEÇ GELEN VERİ): aynı ekranda kartın birden çok örneği olabilir (AI Pro özet
 * kartı + kurulum sihirbazının "Kamera" adımı). Bir örnekte seçim değişince (sunucu kabul etti) ÖBÜR örnekler seçimi sunucudan YENİDEN okur
 * — panel sekme yeniden açılana dek bayat "seçilmedi" / eski kamera adı göstermez. Seçimi yapan örnek kendi yanıtını kullanır.
 */
const secimIzleyicileri = new Set<() => void>();

/**
 * UX-088 (istem 136B G5b-3a, B1 AZ): AI Pro'da kart her açılışta 5 satırdı (açıklama + seçim + "Odak: otomatik — bu kamera sabit odağı
 * kabul etmiyor … bekleyin" dahil). `ozet` (YALNIZ AI Pro geçirir): kamera seçili VE bağlı (sunucu doğruladı) iken kart HİÇ çizilmez; değilse
 * tek ileti (seçilmedi / bağlı değil / seçili) + [Kameraları tara] — açıklama ve odak satırı yok (bulanıklığı KP2 kalite kapısı şeritte
 * söyler). Tarama / aday listesi AYNEN. Eski sunucu bağlılığı bildirmezse (`bagli === null`) gizlenmez. AiHub çağrıları prop'suz → AYNEN.
 */
/**
 * INC-B-18 (erken inceleme B:G5b-3a G5b3a-2 / PUI-02 / O1, Y650): `ozet` kipinde kart "seçili + bağlı"yken gizleniyordu ama bağlılık yalnız
 * açılışta okunuyordu; UX-046 "Kamera görüntü vermiyor — … Kabin kamerası kartında «Kameraları tara»ya basın" ve sunucunun
 * `kimlikBulunamadi` metni GİZLİ karta yönlendiriyordu. `sorun` (YALNIZ AI Pro: kamera kare vermiyor / kamera koptu / hazırlık kamera
 * hatasıyla durdu): kart gizlenmez ve sorun belirdiğinde durum YENİDEN okunur (GEÇ GELEN VERİ); odak yoklaması bağlılığı da tazeler.
 */
export function KabinKamerasiKarti({ kilitli = false, ozet = false, sorun = false }: {
  kilitli?: boolean;
  /** `"katli"` (AI Hub fantom, K-b22 #13): `ozet` gibi, ayrıca durum okunana dek de çizilmez — katlı kart açılışta bir an görünüp kaybolmaz. */
  ozet?: boolean | "katli";
  sorun?: boolean;
}) {
  const { t } = useTranslation();
  const [secili, setSecili] = useState<Secim | null>(null);
  const [yuklendi, setYuklendi] = useState(false);
  const [adaylar, setAdaylar] = useState<Aday[] | null>(null);
  const [taraniyor, setTaraniyor] = useState(false);
  // AP-23: seçili kamera BUGÜN takılı mı (sunucu aygıt listesinden; null = bilinmiyor / eski sunucu → eski satır) + güncel indeks.
  const [bagli, setBagli] = useState<boolean | null>(null);
  const [guncelIndeks, setGuncelIndeks] = useState<number | null>(null);
  const [odak, setOdak] = useState<OdakDurumu | null>(null);

  // AP-23: GET / tarama / seçim yanıtlarının hepsi sunucunun bağlantı durumunu taşır (alan yoksa — eski sunucu — bilinmiyor).
  const baglantiyiAl = (r: Baglanti | null | undefined) => {
    setBagli(typeof r?.bagli === "boolean" ? r.bagli : null);
    setGuncelIndeks(typeof r?.guncelIndeks === "number" ? r.guncelIndeks : null);
  };

  const yukle = useCallback(async () => {
    const r = await apiGet<({ secili: Secim | null; odak?: OdakDurumu } & Baglanti) | null>("/settings/kabin-kamerasi", null, { silent: true });
    setSecili(r?.secili ?? null);
    baglantiyiAl(r);
    setOdak(r?.odak ?? null);
    setYuklendi(r !== null);
  }, []);

  // TE-5: kamera açılınca / bırakılınca odak durumu değişir; okunamayan tur eldekini SİLMEZ
  const odakTazele = useCallback(async () => {
    const r = await apiGet<({ odak?: OdakDurumu } & Baglanti) | null>("/settings/kabin-kamerasi", null, { silent: true });
    if (r) {
      setOdak(r.odak ?? null);
      baglantiyiAl(r); // INC-B-18: kamera sonradan çıkarıldıysa / takıldıysa bağlılık da tazelenir (yalnız açılışta okunuyordu)
    }
  }, []);
  useEffect(() => {
    if (!kilitli) return undefined;
    const id = setInterval(() => void odakTazele(), ODAK_YOKLAMA_MS);
    return () => {
      clearInterval(id);
      void odakTazele(); // kamera bırakıldı → son durum
    };
  }, [kilitli, odakTazele]);

  useEffect(() => {
    void yukle();
  }, [yukle]);
  // INC-B-24 (c): başka örnekteki seçim → bu örnek yeniden okur (kendi seçiminde kendini okutmaz)
  const kendiIzleyicisi = useRef<(() => void) | null>(null);
  useEffect(() => {
    const izle = () => void yukle();
    kendiIzleyicisi.current = izle;
    secimIzleyicileri.add(izle);
    return () => {
      secimIzleyicileri.delete(izle);
    };
  }, [yukle]);
  // INC-B-18 · GEÇ GELEN VERİ: panel kamera sorunu bildirdiğinde (sonradan) seçim + bağlılık yeniden okunur — bayat "bağlı" kararı kalmaz.
  useEffect(() => {
    if (sorun) void yukle();
  }, [sorun, yukle]);

  // INC-B-24 (c) · INC-B-32 VG-1: seçimi değiştiren eylemden (seçim / tarama) sonra aynı ekrandaki ÖBÜR örnekler sunucudan yeniden okur
  const oburOrnekleriTazele = () => {
    secimIzleyicileri.forEach((f) => {
      if (f !== kendiIzleyicisi.current) f();
    });
  };

  const tara = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Tara düğmesi kilitliyken pasif (tek çağıran) */
    if (kilitli) return;
    setTaraniyor(true);
    try {
      // KD madde 0: kamera açılışı genel 8 sn sınırına bağlı değil (yavaş sürücüde "bağlı değil" sanılıyordu); zaman aşımı metni
      // KAMERAYA özgü ("model yüklemesi" DEĞİL).
      const r = await apiPost<({ kameralar: Aday[]; secili: Secim | null } & Baglanti) | null>("/settings/kabin-kamerasi/tara", {}, null, {
        timeoutMs: KAMERA_TIMEOUT_MS,
        zamanAsimiMesaji: t("ayarlar.kabinKamerasi.taramaZamanAsimi"),
      });
      if (r) {
        setAdaylar(r.kameralar);
        setSecili(r.secili);
        baglantiyiAl(r); // AP-23: takıldıysa "BAĞLI DEĞİL"den çıkar
        oburOrnekleriTazele(); // INC-B-32 VG-1: tarama da seçimi / bağlılığı değiştirebilir (kamera takıldı) → öbür örnekler yeniden okur
      }
    } finally {
      setTaraniyor(false);
    }
  };

  const sec = async (indeks: number) => {
    /* istanbul ignore if -- ULASILAMAZ: kamera seçim düğmeleri kilitliyken pasif (tek çağıran) */
    if (kilitli) return;
    const r = await apiPost<({ secili: Secim } & Baglanti) | null>("/settings/kabin-kamerasi", { indeks }, null);
    if (r?.secili) {
      setSecili(r.secili);
      setOdak(null); // yeni kamera henüz açılmadı → odak bilinmiyor
      emitToast(t("ayarlar.kabinKamerasi.secildi", { indeks }), "success");
      baglantiyiAl(r); // AP-23: yeni seçimin bağlantı durumu
      oburOrnekleriTazele(); // INC-B-24 (c): aynı ekrandaki öbür örnekler
    }
  };

  if (ozet === "katli" && !yuklendi) return null;
  if (ozet && !sorun && yuklendi && secili && bagli === true && !adaylar && !taraniyor) return null;

  return (
    <View style={styles.kutu} testID="kabin-kamerasi-bolumu">
      <View style={styles.baslikSatiri}>
        <Camera color={colors.primary} size={20} />
        <Text style={styles.baslik}>{t("ayarlar.kabinKamerasi.baslik")}</Text>
      </View>
      {ozet ? null : <Text style={styles.aciklama}>{t("ayarlar.kabinKamerasi.aciklama")}</Text>}
      {yuklendi ? (
        secili ? (
          <Text style={[styles.durum, secili.kimlik?.ad && bagli === false ? styles.uyari : null]} testID="kabin-kamerasi-secili">
            {secili.kimlik?.ad
              ? bagli === false
                ? t("ayarlar.kabinKamerasi.seciliKameraBagliDegil", { ad: secili.kimlik.ad, vidpid: secili.kimlik.vidpid ?? "?" })
                : t("ayarlar.kabinKamerasi.seciliKameraAdli", {
                    indeks: guncelIndeks ?? secili.indeks,
                    ad: secili.kimlik.ad,
                    vidpid: secili.kimlik.vidpid ?? "?",
                  })
              : t("ayarlar.kabinKamerasi.seciliKamera", { indeks: secili.indeks })}
          </Text>
        ) : (
          <Text style={[styles.durum, styles.uyari]} testID="kabin-kamerasi-secilmedi">
            {t("ayarlar.kabinKamerasi.secilmedi")}
          </Text>
        )
      ) : null}
      {!ozet && secili && odak?.kip ? (
        <Text style={styles.aciklama} testID="kabin-kamerasi-odak">
          {odak.kip === "sabit"
            ? t("ayarlar.kabinKamerasi.odakSabit", { deger: odak.deger })
            : odak.neden === "net_degil"
              ? t("ayarlar.kabinKamerasi.odakOtomatikNetDegil")
              : t("ayarlar.kabinKamerasi.odakOtomatik")}
        </Text>
      ) : null}
      <TouchableOpacity
        style={[styles.dugme, kilitli && styles.kilitli]}
        onPress={() => void tara()}
        disabled={taraniyor || kilitli}
        accessibilityRole="button"
        accessibilityState={{ disabled: taraniyor || kilitli }}
        testID="kabin-kamerasi-tara"
      >
        {taraniyor ? <ActivityIndicator color="#fff" /> : <Text style={styles.dugmeMetni}>{t("ayarlar.kabinKamerasi.tara")}</Text>}
      </TouchableOpacity>
      {taraniyor ? (
        <Text style={styles.aciklama} testID="kabin-kamerasi-taraniyor">
          {t("ayarlar.kabinKamerasi.taraniyor")}
        </Text>
      ) : null}
      {adaylar && adaylar.length === 0 ? <Text style={styles.aciklama}>{t("ayarlar.kabinKamerasi.bulunamadi")}</Text> : null}
      {adaylar?.map((a) => (
        <View key={a.indeks} style={styles.aday} testID={`kabin-kamerasi-aday-${a.indeks}`}>
          {a.onizleme ? (
            <Image source={{ uri: `data:image/jpeg;base64,${a.onizleme}` }} style={styles.onizleme} resizeMode="contain" />
          ) : null}
          <View style={styles.adayMetin}>
            <Text style={styles.adayBaslik}>
              {a.ad
                ? t("ayarlar.kabinKamerasi.kameraAdiTam", { indeks: a.indeks, ad: a.ad, vidpid: a.vidpid ?? "?" })
                : t("ayarlar.kabinKamerasi.kameraAdi", { indeks: a.indeks })}
            </Text>
            <Text style={styles.aciklama}>{t("ayarlar.kabinKamerasi.cozunurluk", { genislik: a.genislik, yukseklik: a.yukseklik })}</Text>
          </View>
          <TouchableOpacity
            style={[styles.secenek, secili?.indeks === a.indeks && styles.secenekSecili, kilitli && styles.kilitli]}
            onPress={() => void sec(a.indeks)}
            disabled={kilitli}
            accessibilityRole="button"
            accessibilityState={{ selected: secili?.indeks === a.indeks, disabled: kilitli }}
            testID={`kabin-kamerasi-sec-${a.indeks}`}
          >
            <Text style={[styles.secenekMetni, secili?.indeks === a.indeks && styles.secenekMetniSecili]}>
              {secili?.indeks === a.indeks ? t("ayarlar.kabinKamerasi.seciliEtiket") : t("ayarlar.kabinKamerasi.bunuSec")}
            </Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  kutu: {
    marginVertical: spacing.sm,
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  kilitli: { opacity: 0.5 },
  baslikSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  baslik: { fontSize: typography.body, fontWeight: "700", color: colors.text },
  aciklama: { fontSize: typography.caption, color: colors.textMuted },
  durum: { fontSize: typography.body, color: colors.text, fontWeight: "600" },
  uyari: { color: colors.danger },
  dugme: {
    minHeight: touch.min,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    alignSelf: "flex-start",
  },
  dugmeMetni: { color: "#fff", fontWeight: "700" },
  aday: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  onizleme: { width: 120, height: 68, borderRadius: radius.sm, backgroundColor: colors.border },
  adayMetin: { flex: 1, minWidth: 120 },
  adayBaslik: { fontSize: typography.body, fontWeight: "700", color: colors.text },
  secenek: {
    minHeight: touch.min,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  secenekSecili: { backgroundColor: colors.primary },
  secenekMetni: { color: colors.primary, fontWeight: "700" },
  secenekMetniSecili: { color: "#fff" },
});

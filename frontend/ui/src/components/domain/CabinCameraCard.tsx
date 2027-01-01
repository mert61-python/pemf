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
import { Image, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Camera, Check, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";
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
export function CabinCameraCard({ kilitli = false, ozet = false, sorun = false, gomulu = false, satir = false, cercevesiz = false, onKapat }: {
  kilitli?: boolean;
  /** `"katli"` (AI Hub fantom, K-b22 #13): `ozet` gibi, ayrıca durum okunana dek de çizilmez — katlı kart açılışta bir an görünüp kaybolmaz. */
  ozet?: boolean | "katli";
  sorun?: boolean;
  /** AI Pro: tek satır (simge · ad ve seçili kamera · düğme); açıklama ve odak satırı yazılmaz. */
  satir?: boolean;
  /** Çerçeveyi çağıran çizer (kalibrasyon satırıyla aynı panelde). */
  cercevesiz?: boolean;
  /** AI Hub (petri, fantom): çağıranın panelinde, çerçevesiz; ad, seçili kamera ve düğmeler tek satırda. */
  gomulu?: boolean;
  /** Verilirse kapatma düğmesi çizilir. */
  onKapat?: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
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

  const secim = !yuklendi ? null : secili ? (
    <Text style={[satir ? s.aciklama : s.durum, secili.kimlik?.ad && bagli === false ? s.uyari : null]} testID="kabin-kamerasi-secili">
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
    <Text style={[satir ? s.aciklama : s.durum, s.uyari]} testID="kabin-kamerasi-secilmedi">{t("ayarlar.kabinKamerasi.secilmedi")}</Text>
  );
  const taraDugmesi = (
    <Button variant="secondary" icon={<RefreshCw />} label={t("ayarlar.kabinKamerasi.tara")} loading={taraniyor} disabled={kilitli} onPress={() => void tara()} testID="kabin-kamerasi-tara" />
  );

  return (
    <View style={[s.kutu, gomulu ? s.gomulu : cercevesiz ? s.panelde : s.cerceve]} testID="kabin-kamerasi-bolumu">
      {satir || gomulu ? (
        <View style={s.satir}>
          <Camera color={colors.textSecondary} size={s.simge.width} />
          <View style={s.satirMetni}>
            <Text style={s.baslik}>{t("ayarlar.kabinKamerasi.baslik")}</Text>
            {secim}
          </View>
          {taraDugmesi}
          {onKapat ? <CloseButton onPress={onKapat} testID="kabin-kamerasi-kapat" /> : null}
        </View>
      ) : (
        <View style={s.baslikSatiri}>
          <Camera color={colors.accent} size={s.simge.width} />
          <Text style={s.baslik}>{t("ayarlar.kabinKamerasi.baslik")}</Text>
        </View>
      )}
      {satir ? null : (
        <>
          {ozet ? null : <Text style={s.aciklama}>{t("ayarlar.kabinKamerasi.aciklama")}</Text>}
          {gomulu ? null : secim}
          {!ozet && secili && odak?.kip ? (
            <Text style={s.aciklama} testID="kabin-kamerasi-odak">
              {odak.kip === "sabit"
                ? t("ayarlar.kabinKamerasi.odakSabit", { deger: odak.deger })
                : odak.neden === "net_degil"
                  ? t("ayarlar.kabinKamerasi.odakOtomatikNetDegil")
                  : t("ayarlar.kabinKamerasi.odakOtomatik")}
            </Text>
          ) : null}
          {gomulu ? null : <View style={s.dugmeler}>{taraDugmesi}</View>}
        </>
      )}
      {taraniyor ? <Text style={s.aciklama} testID="kabin-kamerasi-taraniyor">{t("ayarlar.kabinKamerasi.taraniyor")}</Text> : null}
      {adaylar && adaylar.length === 0 ? <Text style={s.aciklama}>{t("ayarlar.kabinKamerasi.bulunamadi")}</Text> : null}
      {adaylar?.map((a) => {
        const buSecili = secili?.indeks === a.indeks;
        return (
          <View key={a.indeks} style={s.aday} testID={`kabin-kamerasi-aday-${a.indeks}`}>
            {a.onizleme ? <Image source={{ uri: `data:image/jpeg;base64,${a.onizleme}` }} style={s.onizleme} resizeMode="contain" /> : null}
            <View style={s.adayMetin}>
              <Text style={s.adayBaslik}>
                {a.ad
                  ? t("ayarlar.kabinKamerasi.kameraAdiTam", { indeks: a.indeks, ad: a.ad, vidpid: a.vidpid ?? "?" })
                  : t("ayarlar.kabinKamerasi.kameraAdi", { indeks: a.indeks })}
              </Text>
              <Text style={s.aciklama}>{t("ayarlar.kabinKamerasi.cozunurluk", { genislik: a.genislik, yukseklik: a.yukseklik })}</Text>
            </View>
            {/* `accessibilityState` tarayıcıya ulaşmaz → seçili olduğu etiketten okunur */}
            <Button
              variant="secondary" icon={buSecili ? <Check /> : undefined} disabled={kilitli} onPress={() => void sec(a.indeks)} testID={`kabin-kamerasi-sec-${a.indeks}`}
              label={buSecili ? t("ayarlar.kabinKamerasi.seciliEtiket") : t("ayarlar.kabinKamerasi.bunuSec")}
            />
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kutu: { gap: d.space.sm },
    cerceve: { padding: d.space.md, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    panelde: { paddingVertical: d.space.md, paddingHorizontal: d.layout.pad },
    satir: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    // Dar panelde düğme alt satıra iner, ad ve seçili kamera ezilmez.
    satirMetni: { ...fillWrapRow(200), gap: 2 },
    gomulu: { width: "100%", paddingTop: d.space.sm }, // satırda da sütunda da çizilir: `flexBasis` sütunda boy olurdu
    baslikSatiri: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    simge: { width: d.control.icon },
    baslik: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    aciklama: { color: colors.textSecondary, fontSize: d.type.small },
    durum: { color: colors.text, fontSize: d.type.body, fontWeight: "500" },
    uyari: { color: colors.warn },
    dugmeler: { flexDirection: "row", flexWrap: "wrap" },
    aday: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md, paddingVertical: d.space.sm, borderTopWidth: 1, borderTopColor: colors.line },
    onizleme: { width: 120, height: 68, borderRadius: radius.control, backgroundColor: colors.media },
    adayMetin: { flex: 1, minWidth: 120, gap: 2 },
    adayBaslik: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
  });

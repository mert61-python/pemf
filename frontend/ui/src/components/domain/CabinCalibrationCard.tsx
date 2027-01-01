/**
 * KABİN KALİBRASYONU (KD · sahip kararları Y258–Y260; KD-2 çok konumlu, 2026-11-10) — sabit düzlem kalibrasyonu ekranı. Araştırma
 * profili, AI Pro panelinde petri / fantom modeliyle; masaüstü + telefon + web (kare ARKA UÇTAKİ kabin kamerasından gelir).
 *
 * Akış (KD-2 — gerçek tezgâh karelerinde tek konum başka yerde 2,5 cm'ye kaçtı): plakayı kabinin bir yanına koy → Kare al (kuyular
 * sunucuda OTOMATİK bulunur, köşeler görüntüde 1–4 numaralı çizilir; dokunma yok) → numaralı köşelerden en az ikisinin (tercihen
 * çapraz) sol / ön cama uzaklığı → Konumu ekle → plakayı öbür yana koy, tekrarla → lens konumu → Hesapla → Kaydet (lens uyarısı AÇIK
 * onay ister). "Doğrula": plaka başka yerde, ≥ 1 köşe → plaka MERKEZİ farkı. Numune tabanı (altlık) ve "kalibre etmeden devam"
 * (kamera ~≤ 2 cm oynadıysa) aynı kartta. Bütün kurallar / eşikler / nedenler arka uçtan (`/api/ai/pro/kalibrasyon/*`).
 * KK1 (istem 65): lens kutuları SON kalibrasyonda ölçülen değerlerle dolu gelir ("son kalibrasyondan" etiketi; İ2 — plaka köşeleri DOLU
 * GELMEZ) · kalibrasyonu başka bilgisayara taşıma (dışa / içe aktarma) + kabin kimliği `CabinCalibrationPack` bölümünde.
 * KI1 (istem 83, Y381): konum kabinin SABİT işaretlerinden (iki yeşil halka + taban klipsleri) kendiliğinden bulunur — normal ekranda
 * yalnız durum ("Kabin işaretleri: n / N görünüyor · konum hazır"), "İşaretleri denetle" ve işaretli kare. Cetvel kutuları, iki konum,
 * lens, Hesapla / Kaydet, Doğrula ve "kalibre etmeden devam" normal kullanıcıdan KALKTI → "Elle kalibrasyon" açılır bölümünde (yalnız
 * işaretler hiç görünmüyorsa; uçlar geriye uyum için durur). Numune tabanı, fantom ve paket bölümleri AYNEN.
 * G5b-3b (istem 136B, B1 İDEAL — UX-094 / UX-095): günlük kart = başlık + tek durum satırı + yalnız ENGEL varsa onun tek düğmesi + Örnek
 * ayarları; kurulum / servis işleri (işaret ayrıntısı, Doğrula, elle kalibrasyon, kalibre etmeden devam, paket) "Kabin servisi"
 * penceresinde (`CabinService`, yeni rota yok); kabin kurulmamışsa "Kabini hazırla" → `CabinSetupWizard` (5 adım). İstekler, durum
 * ve iletiler bu kartta TEK kaynak.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Image, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Camera, ChevronDown, ChevronRight, Crosshair, RefreshCw, Ruler, ScanLine } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiGet, apiPost, KAMERA_TIMEOUT_MS } from "@/services/apiClient";
import { ondalikMetni } from "@/i18n/lang";
import { measureText } from "@/utils/measureText";
import {
  CabinCalibrationPack,
  type AlanKalibrasyonuDurumu,
  type KabinKimligiDurumu,
} from "@/components/domain/CabinCalibrationPack";
import { CabinCameraCard } from "@/components/domain/CabinCameraCard";
import { kabinKamerasiKullanilir } from "@/components/domain/RunCondition";
import { CabinSetupWizard, type KurulumAdimi } from "@/components/domain/CabinSetupWizard";
import { CabinService, useKabinSurusuNedeni } from "@/components/domain/CabinService";
import { useBringIntoView } from "@/context/ScrollToContext";
import { tarihSaatMetni } from "@/utils/dateFormat";

type Kip = "kalibrasyon" | "dogrulama";
type MesajYeri = "isaret" | "taban" | "fantom" | null;
interface Kare {
  kareKimligi: string;
  genislik: number;
  yukseklik: number;
  image_base64: string;
  /** `neden`: KA KP1 / KP2 makine kodu ("geometri" · "kalite:karanlik" …; eski backend göndermez). */
  plaka: { bulundu: boolean; kuyuSayisi: number; kareSayisi: number; metin: string | null; neden?: string | null };
  /** R4-B.2: Doğrula karesinin işaret pozu tazelemesi (`neden` "hata" = beklenmeyen hata; eski backend göndermez). */
  isaret?: { gecerli?: boolean; neden?: string | null; eylem?: string | null };
}
interface Olcu {
  sol: string;
  on: string;
}
interface Konum {
  kareKimligi: string;
  olcum: Olcu[];
}
interface IsaretOzeti {
  gecerli: boolean | null;
  neden: string | null;
  eylem: string | null;
  gorunen: number | null;
  toplam: number | null;
  rmsPx?: number | null;
  zaman?: string | null;
  sonOynama?: { tarih?: string; fark_mm?: number } | null;
  /** KA KP11: son denetimin görüntü kalitesi kararı (karanlik / parlak / bulanik; geçtiyse null). Neden metni `eylem`de (sunucu dili). */
  kalite?: string | null;
}
interface Durum {
  var: boolean;
  gecerli: boolean;
  /** Dosya okunamadı / bozuk (yalnız nedeni belirtir; metin `hataMetni`). */
  hata?: string | null;
  hataMetni?: string;
  kaynak?: "isaret" | "elle" | null;
  isaret?: IsaretOzeti | null;
  tarih?: string;
  konumSayisi?: number;
  izdusumHatasiPx?: number;
  lensFarkiCm?: number | null;
  kameraAdi?: string | null;
  kameraVidPid?: string | null;
  olculenLensTabanCm?: number | null;
  olculenLensCm?: { sol: number; on: number; taban: number } | null;
  alanKalibrasyonu?: AlanKalibrasyonuDurumu | null;
  kabinKimligi?: KabinKimligiDurumu | null;
  gorusAlani?: { on: number | null; arka: number | null; sol: number | null; sag: number | null } | null;
  sahneDenetimi?: boolean;
  eski?: boolean;
  eskiTarih?: string | null;
  /** Seçili kabin kamerası şu an takılı mı (null = bilinmiyor; 2.4.5 öncesi sunucu göndermez). */
  kameraBagli?: boolean | null;
  tabanYukseltmesiCm?: number;
  fantom?: { kalinlikCm: number | null; tumorDerinligiCm: number | null; boyCm: (number | null)[] | null };
}
interface Sonuc {
  gecerli: boolean;
  nedenler: { kod: string; metin: string }[];
  izdusumHatasiPx: number | null;
  olcumUyumuMm: number | null;
  yayilimCm: number | null;
  konumlar: { koseSapmasiMm: (number | null)[]; kuyuIzdusumPx: number; merkezCm: number[] }[];
  caprazDogrulamaCm: (number | null)[] | null;
  hesaplananLensCm: number[] | null;
  olculenLensCm: number[] | null;
  lensYatayFarkiCm: number | null;
  lensDikeyFarkiCm: number | null;
  lensUyarisi: boolean;
  gorusAlani: { onCm: number | null; arkaCm: number | null; solCm: number | null; sagCm: number | null } | null;
  sahne: { oznitelik: number; denetim: boolean } | null;
  esikler: { izdusumPx: number; lensCm: number; lensDikeyCm: number; olcumMm: number; yayilimCm: number; konumAsgari: number };
}
interface Dogrulama {
  farkCm: (number | null)[];
  merkezFarkCm: number;
  gecti: boolean;
  esikCm: number;
}

const sayi = (s: string) => Number(String(s).replace(",", "."));
const gecerliSayi = (s: string) => s.trim() !== "" && Number.isFinite(sayi(s));
const BOS_FANTOM = { kalinlik: "", derinlik: "", boy: "", en: "" };
const bosOlcu = (): Olcu[] => Array.from({ length: 4 }, () => ({ sol: "", on: "" }));
const olculen = (o: Olcu[]) => o.filter((x) => gecerliSayi(x.sol) && gecerliSayi(x.on)).length;
const cm = (v: number | null | undefined) => (v == null ? "—" : ondalikMetni(v, 1));
/** KA KP15: "son oynama" notunun temel akışta gösterildiği süre (ms) — 24 saat. */
const SON_OYNAMA_GOSTERIM_MS = 24 * 3600 * 1000;
/**
 * TE-14 (b) (tezgâh 15-12 16:20 → 16:28, `kam_12`): işaretler örtülüyken basılan "İşaretleri denetle"nin "çoğu kapalı" iletisi, sonraki
 * denetimler (sürüş döngüsü, AI Pro'daki "İşaretleri denetle") bütün işaretleri görürken de ekranda KALIYORDU — kart durumu yalnız açılışta
 * okuyordu. Kart açıkken durum bu aralıkla yeniden okunur; sunucudaki SON denetim değiştiyse eski denetim iletisi kalkar.
 */
export const ISARET_DURUM_YOKLAMA_MS = 5000;
/**
 * TE-14 (a) (tezgâh 15-12 16:16, `kam_4`): "İşaretleri denetle" karesi TEK karedir (canlı değil); ışık kapandıktan sonra da saatsiz ve
 * işaretsiz duruyor, canlı görüntü sanılıyordu. Kare denetim saatiyle yazılır; bu süre dolunca ya da sunucuda daha yeni denetim olunca ESKİ.
 */
export const ISARET_KARE_TAZE_MS = 15000;
/** DA-20 (G5b3c-DG-2): günlük kartta geçen "Doğrula" sonucu bu kadar durur, sonra kart tek durum satırına döner (sonuç Servis'te kalır). */
export const DOGRULAMA_SONUCU_MS = 60000;
/** Sunucunun yerel zaman damgasından ("2026-12-15T16:14:32+0300") saat. Damga yoksa (eski backend) karenin geldiği an. */
const denetimSaati = (zaman: string | null | undefined) => (zaman ? zaman.slice(11, 19) : new Date().toTimeString().slice(0, 8));

/**
 * Kartın sakladıkları. Ekran genişleyince / daralınca kart başka yere taşınır ve baştan kurulur: kaydedilmemiş sayılar kayboluyordu (telefon yan
 * çevrilince; 2.4.5 YT-26). Kutuyu çağıran tutar, kart oradan başlar; verilmezse kart yalnız kendi belleğini kullanır.
 */
export type CalibrationDraft = Map<string, unknown>;

/** `useState` gibi; değeri `draft`ta da durur ve yeniden kurulunca oradan başlar. */
function useKept<T>(draft: CalibrationDraft | undefined, name: string, initial: T) {
  const pair = useState<T>(() => (draft?.has(name) ? (draft.get(name) as T) : initial));
  const [value] = pair;
  useLayoutEffect(() => void draft?.set(name, value), [draft, name, value]);
  return pair;
}

export function CabinCalibrationCard({ model, kilitli = false, onFantomEksik, onKalibrasyonYok, kameraOynamis = false, cercevesiz = false, draft }: {
  model: "petri" | "fantom";
  kilitli?: boolean;
  /** UX-034: fantom modelinde kalibrasyon geçerli ama fantom kalınlığı girilmemiş → true (AI Pro "Hazırlığı Başlat"ı kapatır). */
  onFantomEksik?: (eksik: boolean) => void;
  /** UX-046: sunucu "kalibrasyon yok" dedi (`var: false`) → true; okunamadıysa (null) bilinmiyor → false (yanlış yönlendirme yok). */
  onKalibrasyonYok?: (yok: boolean) => void;
  /** UX-080: AI Pro kapısı şu an "kamera oynamış" diyor (panel hazırlığı) → durum satırı yeşil "konum hazır" DEMEZ (son denetim eski). */
  kameraOynamis?: boolean;
  /** Çerçeveyi çağıran çizer (görüntü panelinin altlığı, kabin paneli). */
  cercevesiz?: boolean;
  draft?: CalibrationDraft;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [durum, setDurum] = useState<Durum | null>(null);
  const [kip, setKip] = useKept<Kip | null>(draft, "kip", null);
  const [kare, setKare] = useKept<Kare | null>(draft, "kare", null);
  const [aliniyor, setAliniyor] = useState(false);
  const [olcum, setOlcum] = useKept<Olcu[]>(draft, "olcum", bosOlcu());
  const [konumlar, setKonumlar] = useKept<Konum[]>(draft, "konumlar", []);
  const [lens, setLens] = useKept(draft, "lens", { sol: "", on: "", taban: "" });
  const [plakaYuk, setPlakaYuk] = useKept(draft, "plakaYuk", "2");
  const [sonuc, setSonuc] = useKept<Sonuc | null>(draft, "sonuc", null);
  const [lensOnay, setLensOnay] = useKept(draft, "lensOnay", false);
  const [dogrulama, setDogrulama] = useState<Dogrulama | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  /** Hangi bölümün düğmesine basıldı: ileti orada çizilir, kartın dibinde değil (ekranın altında kalıp görülmüyordu). null = genel yer. */
  const [eylem, setEylem] = useState<{ yer: MesajYeri }>({ yer: null }); // her basışta yeni nesne
  const mesajYeri = eylem.yer;
  /** TE-14 (b): `mesaj` bir işaret denetiminin iletisiyse o denetimin sunucu zamanı (yoksa undefined) — daha yeni denetim gelince ileti kalkar. */
  const mesajDenetimZamaniRef = useRef<string | null | undefined>(undefined);
  const [mesgul, setMesgul] = useState(false);
  const [genislik, setGenislik] = useState(0);
  // INC-B-24 (d) (Y660): Servis / sihirbaz İÇERİĞİNİN ölçülen genişliği — oradaki kareler arkadaki kartın genişliğiyle değil bununla
  // boyutlanır (pencere en çok rs(640) ve kırpar; kart masaüstünde ~1000 px → 960 px kare sağdan kırpılıyordu)
  const [pencereGenislik, setPencereGenislik] = useState(0);
  // INC-B-24 (e) (Y660): günlük kartta BAŞLATILAN işaret denetimi / Doğrula bölümü sonucu görünürken kartta kalır (sonuç durumu değiştirip
  // bölümü kapalı Servis'e taşımaz); Servis açılınca bölümler pencereye geçer.
  const [isaretGunlukte, setIsaretGunlukte] = useState(false);
  const [dogrulaGunlukte, setDogrulaGunlukte] = useState(false);
  const [fantom, setFantom] = useKept(draft, "fantom", BOS_FANTOM);
  const [tabanUzaklik, setTabanUzaklik] = useKept(draft, "tabanUzaklik", "");
  // KK1 f (İ2): son kalibrasyonda ÖLÇÜLEN lens (dile göre ondalık) — kutular boşsa bununla dolar; eşitken "son kalibrasyondan" etiketi
  const [lensSon, setLensSon] = useState<{ sol: string; on: string; taban: string } | null>(null);
  // KI1: işaret denetimi (normal ekran) + eski elle kalibrasyon bölümü (kapalı başlar)
  const [elleAcik, setElleAcik] = useKept(draft, "elleAcik", false);
  // KA KP15 (istem 112 · Y473): "Numune ayarları" ve "Gelişmiş" katları kapalı başlar; açık / kapalı durumu bellekte (kart açık kaldıkça).
  const [numuneAcik, setNumuneAcik] = useKept(draft, "numuneAcik", false);
  // UX-094 / UX-095 (G5b-3b): eski "Gelişmiş" katı → "Kabin servisi" penceresi; kurulum sihirbazı (kabin hazır değilse "Kabini hazırla")
  const [servisAcik, setServisAcik] = useKept(draft, "servisAcik", false);
  const [kurulumAcik, setKurulumAcik] = useState(false);
  // INC-B-23 (Y660, YÜKSEK — Y221): donanım AI Pro DIŞINDAN sürülürken / durumu belirsizken (Manuel, Otomatik, başka istemci, modül) bu iki
  // tam ekran pencere AÇILMAZ (düğmeler pasif + neden); açıkken sürüş başlarsa pencere kendi ACİL DURDUR'unu çizer (web) ya da kapanır (native).
  const kilitNedeni = useKabinSurusuNedeni(); // INC-B-31 I18N-1: neden başına doğru eylem metni
  const surus = kilitNedeni !== null;
  /** Hangi pencere açık. Önceki eylemin iletisi öteki yere taşınmaz: «Kapat»a basınca eski bir hata o düğmenin sonucu gibi çıkıyordu (YT-17). */
  const pencereyeGec = useCallback((ad: "servis" | "kurulum" | null) => {
    setServisAcik(ad === "servis");
    setKurulumAcik(ad === "kurulum");
    setMesaj(null);
  }, []);
  const servisiKapat = useCallback(() => pencereyeGec(null), [pencereyeGec]);
  const kartta = !servisAcik && !kurulumAcik;
  // Düğme ekranın kenarındaysa sayfa iletiye kayar. Pencere açıkken kaymaz, sayfa arkadadır.
  const iletiKutusu = useBringIntoView(useMemo(() => (kartta && mesaj ? { eylem } : null), [kartta, mesaj, eylem]));
  const [denetleniyor, setDenetleniyor] = useState(false);
  const [isaretKare, setIsaretKare] = useState<{ b64: string; w: number; h: number; zaman: string | null; saat: string } | null>(null);
  const [isaretKareSuresiDoldu, setIsaretKareSuresiDoldu] = useState(false);

  /** R4-B.2: kutusuna sunucudan EN AZ BİR KEZ değer gelmiş alanlar (kart açık kaldıkça). */
  const [gelenAlanlar] = useKept(draft, "gelenAlanlar", new Set<string>());
  const gelenAlanlarRef = useRef(gelenAlanlar);
  /**
   * R4-B.2: `yoklama` (açılış + 5 sn'lik arka plan okuması) kutuya yalnız sunucudan İLK KEZ gelen değeri yazar (GEÇ GELEN VERİ); bir kez gelmiş
   * alana dokunmaz — yoksa kullanıcının değiştirmek için SİLDİĞİ değer geri geliyordu. Kullanıcı eylemi (İşaretleri denetle, içe aktarma) boş
   * kutuyu doldurur. R4b-F.2: bölüm KAYDI (fantom Kaydet, taban Uygula) bu kipte; kendi alanlarını önce "gelmemiş" sayar → yalnız KENDİ
   * kutuları sunucudaki değeri gösterir, öteki bölümde silinmiş değer geri gelmez.
   */
  // UX-034: fantom modelinde geçerli kalibrasyon + kalınlık yok → eksik; ebeveyne (AI Pro) bildir, "Örnek ayarları" katını aç.
  const fantomEksik = model === "fantom" && !!durum?.gecerli && !((durum?.fantom?.kalinlikCm ?? 0) > 0);
  useEffect(() => {
    onFantomEksik?.(fantomEksik);
    if (fantomEksik) setNumuneAcik(true);
  }, [fantomEksik, onFantomEksik]);
  const kalibrasyonYok = durum?.var === false;
  useEffect(() => {
    onKalibrasyonYok?.(kalibrasyonYok);
  }, [kalibrasyonYok, onKalibrasyonYok]);
  const durumUygula = useCallback((d: Durum | null, yoklama = false) => {
    // R4b-1: BAŞARISIZ okuma (null — yoklama / yeniden okuma zaman aşımı, ağ) son iyi durumu SİLMEZ: bölüm kaybolup klavye kapanıyordu.
    // Sunucu "kalibrasyon yok"u null ile değil `{ var: false }` ile söyler.
    if (!d) return;
    setDurum(d);
    const kutuya = <T,>(alan: string, v: T | null | undefined): T | null => {
      if (v == null) return null;
      const ilk = !gelenAlanlarRef.current.has(alan);
      gelenAlanlarRef.current.add(alan);
      return ilk || !yoklama ? v : null;
    };
    if (mesajDenetimZamaniRef.current !== undefined && (d.isaret?.zaman ?? null) !== mesajDenetimZamaniRef.current) {
      // TE-14 (b): sunucuda DAHA YENİ bir işaret denetimi var → eski denetimin iletisi bayat; güncel durum metni (isaretMetni) gösterilir
      mesajDenetimZamaniRef.current = undefined;
      setMesaj(null);
    }
    const ol = d.olculenLensCm;
    if (ol) {
      const o = { sol: ondalikMetni(ol.sol, 1), on: ondalikMetni(ol.on, 1), taban: ondalikMetni(ol.taban, 1) };
      setLensSon(o);
      if (kutuya("lens", o)) setLens((p) => (p.sol || p.on || p.taban ? p : o)); // kullanıcının yazdığı EZİLMEZ
    }
    if (d.fantom) {
      // BG70: kutu dilin ondalık işaretiyle dolar; en çok 3 basamak (0,01 mm) — yeniden kaydedince ölçü değişmez.
      const metin = (alan: string, v: number | null | undefined) => {
        const gelen = kutuya(alan, v);
        return gelen == null ? "" : measureText(gelen, 3);
      };
      const g = {
        kalinlik: metin("kalinlik", d.fantom.kalinlikCm),
        derinlik: metin("derinlik", d.fantom.tumorDerinligiCm),
        boy: metin("boy", d.fantom.boyCm?.[0]),
        en: metin("en", d.fantom.boyCm?.[1]),
      };
      setFantom((f) => ({ kalinlik: f.kalinlik || g.kalinlik, derinlik: f.derinlik || g.derinlik, boy: f.boy || g.boy, en: f.en || g.en }));
    }
    const lensTaban = kutuya("taban", d.olculenLensTabanCm);
    if (lensTaban != null) {
      const yuk = d.tabanYukseltmesiCm ?? 0;
      setTabanUzaklik((s) => s || measureText(lensTaban - yuk, 1));
    }
  }, []);

  const yukle = useCallback(async (yoklama = false) => {
    durumUygula(await apiGet<Durum | null>("/ai/pro/kalibrasyon", null, { silent: true }), yoklama);
  }, [durumUygula]);
  // INC-B-25 PUI-6 (Y660): kilit (hazırlık / seans — başka istemciden de) pencereleri KAPATIR; eskiden kilitli erken dönüş yalnız sökmüş,
  // `servisAcik` / `kurulumAcik` true kalıyordu → kilit kalkınca pencere kullanıcı istemeden yeniden açılıyordu (sihirbaz baştan).
  useEffect(() => {
    if (kilitli) pencereyeGec(null);
  }, [kilitli, pencereyeGec]);
  const kurulumuKapat = useCallback(() => {
    pencereyeGec(null);
    void yukle();
  }, [pencereyeGec, yukle]);

  useEffect(() => {
    void yukle(true);
    // TE-14 (b): kart açıkken işaret durumu yeniden okunur (denetim başka yerde yapılır — sürüş döngüsü / AI Pro paneli; geç gelen veri)
    const id = setInterval(() => void yukle(true), ISARET_DURUM_YOKLAMA_MS);
    return () => clearInterval(id);
  }, [yukle]);

  useEffect(() => {
    // TE-14 (a): kare tek karedir — kısa süre sonra ESKİ sayılır (ışık / plaka değişmiş olabilir); yeni denetim süreyi baştan başlatır
    setIsaretKareSuresiDoldu(false);
    if (!isaretKare) return undefined;
    const id = setTimeout(() => setIsaretKareSuresiDoldu(true), ISARET_KARE_TAZE_MS);
    return () => clearTimeout(id);
  }, [isaretKare]);

  const hataYakala = (status: number, detail: string | undefined, govde: unknown) => {
    const d = (govde as { detail?: unknown } | null)?.detail;
    if (d && typeof d === "object") {
      const o = d as { mesaj?: string; sonuc?: Sonuc };
      if (o.sonuc) setSonuc(o.sonuc);
      setMesaj(o.mesaj ?? null);
    } else {
      setMesaj(detail ?? t("ai.kalibrasyon.hata"));
    }
  };

  // DA-20 (G5b3c-DG-2 / PUI-5): günlük kart "yalnız engel varsa tek düğme"dir — engeli kaldıran Doğrula'nın bölümü süresiz kalmaz.
  const dogrulamaBitti = dogrulaGunlukte && !durum?.eski && dogrulama?.gecti === true;
  useEffect(() => {
    if (!dogrulamaBitti) return undefined;
    const id = setTimeout(() => setDogrulaGunlukte(false), DOGRULAMA_SONUCU_MS);
    return () => clearTimeout(id);
  }, [dogrulamaBitti]);

  const yeniEylem = (yer: MesajYeri) => {
    setMesaj(null);
    setEylem({ yer });
    mesajDenetimZamaniRef.current = undefined; // TE-14 (b): yeni eylem → önceki denetim iletisi bağı kalkar
  };

  const kareAl = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Kare Al düğmeleri aynı koşulla pasif; baslat kareAl'ı yalnız bu koşul yanlışken çağırır */
    if (kilitli || aliniyor) return;
    yeniEylem(null);
    setDogrulama(null);
    setOlcum(bosOlcu());
    setAliniyor(true);
    try {
      const k = await apiPost<Kare | null>("/ai/pro/kalibrasyon/kare", {}, null, {
        timeoutMs: KAMERA_TIMEOUT_MS,
        zamanAsimiMesaji: t("ai.kalibrasyon.kareZamanAsimi"),
        silent: true,
        onHttpError: hataYakala,
      });
      setKare(k);
    } finally {
      setAliniyor(false);
    }
  };

  const baslat = (yeni: Kip) => {
    /* istanbul ignore if -- ULASILAMAZ: Başlat düğmeleri aynı koşulla pasif (kilitli / kare alınıyor) */
    if (kilitli || aliniyor) return;
    setKip(yeni);
    setKare(null);
    setSonuc(null);
    setLensOnay(false);
    if (yeni === "kalibrasyon") setKonumlar([]);
    void kareAl();
  };

  /** Kare gösterim ölçüsü: bulunduğu yerin genişliği (günlük kart ya da pencere içeriği), en çok 960. */
  const olcek = (gen: number, w: number, h: number) => {
    const g = Math.min(gen || 320, 960);
    return { w: g, h: (g * h) / w };
  };

  // Numaralar arka uçla AYNI (`fixed_plane.KOSE_ADLARI`; görüntüde çizilen 1–4): ön-sol, ön-sağ, arka-sağ, arka-sol.
  const koseAdlari = [
    t("ai.kalibrasyon.kose.onSol"),
    t("ai.kalibrasyon.kose.onSag"),
    t("ai.kalibrasyon.kose.arkaSag"),
    t("ai.kalibrasyon.kose.arkaSol"),
  ];
  const plakaVar = kare?.plaka?.bulundu === true;
  const eklenebilir = plakaVar && olculen(olcum) >= 2;
  const dogrulanabilir = plakaVar && olculen(olcum) >= 1;
  const lensVar = gecerliSayi(lens.sol) && gecerliSayi(lens.on) && gecerliSayi(lens.taban);
  const asgari = sonuc?.esikler.konumAsgari ?? 2;

  const olcuGovdesi = (o: Olcu[]) =>
    o.map((x) => (gecerliSayi(x.sol) && gecerliSayi(x.on) ? { solCm: sayi(x.sol), onCm: sayi(x.on) } : null));

  const konumEkle = () => {
    /* istanbul ignore if -- ULASILAMAZ: Konum Ekle düğmesi eklenebilir değilken pasif; eklenebilir plakalı kareyi gerektirir */
    if (!kare || !eklenebilir) return;
    setKonumlar((p) => [...p, { kareKimligi: kare.kareKimligi, olcum }]);
    setKare(null);
    setOlcum(bosOlcu());
    setSonuc(null);
  };

  const govde = () => ({
    konumlar: konumlar.map((k) => ({ kareKimligi: k.kareKimligi, olcumler: olcuGovdesi(k.olcum) })),
    lens: lensVar ? { solCm: sayi(lens.sol), onCm: sayi(lens.on), tabanCm: sayi(lens.taban) } : null,
    plakaYuksekligiCm: sayi(plakaYuk),
    lensUyarisiniOnayla: lensOnay,
  });

  const istek = async <T,>(yol: string, b: unknown, zaman = AI_TIMEOUT_MS, yer: MesajYeri = null) => {
    setMesgul(true);
    yeniEylem(yer);
    try {
      return await apiPost<T | null>(yol, b, null, { timeoutMs: zaman, silent: true, onHttpError: hataYakala });
    } finally {
      setMesgul(false);
    }
  };

  const hesapla = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Hesapla düğmesi aynı koşulla pasif */
    if (konumlar.length < 2 || mesgul) return;
    const r = await istek<Sonuc>("/ai/pro/kalibrasyon/hesapla", govde());
    if (r) setSonuc(r);
  };

  const kaydet = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Kaydet düğmesi yalnız geçerli sonuçta çizilir ve kalan koşulla pasif */
    if (mesgul || !sonuc?.gecerli || (sonuc.lensUyarisi && !lensOnay)) return;
    const r = await istek<{ durum: Durum }>("/ai/pro/kalibrasyon/kaydet", govde());
    if (r?.durum) {
      setDurum(r.durum);
      setMesaj(t("ai.kalibrasyon.kaydedildi"));
      setKip(null);
      setKare(null);
      setKonumlar([]);
    }
  };

  const dogrula = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Doğrula düğmesi aynı koşulla pasif; doğrulanabilir plakalı kareyi gerektirir */
    if (!kare || !dogrulanabilir || mesgul) return;
    const r = await istek<Dogrulama>("/ai/pro/kalibrasyon/dogrula", { kareKimligi: kare.kareKimligi, olcumler: olcuGovdesi(olcum) });
    if (r) {
      setDogrulama(r);
      void yukle();
    }
  };

  const fantomKaydet = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Fantom Kaydet düğmesi bu koşulla (ve kilitliyken) pasif */
    if (mesgul || !gecerliSayi(fantom.kalinlik)) return;
    // R4b-2: boy / en AYRI AYRI gider; yalnız biri dolu → sunucu 422 ("boy ve en birlikte girilir"), kayıtlı ölçü SİLİNMEZ (eskiden yarım
    // çift sessizce "ikisi de boş" sayılıyordu). INC-B-3: ölçüyü SİLME yalnız iki kutu da BOŞKEN açık `olcuSil` ile — sayı olmayan metin
    // ("9.9cm") null gider ama kayıtlı ölçüyü silmez (sunucu null-null'da ölçüyü korur; 2.4.2 istemcisi de böyle gönderir)
    const olcuSil = fantom.boy.trim() === "" && fantom.en.trim() === "";
    const r = await istek<{ durum: Durum }>("/ai/pro/kalibrasyon/fantom", {
      kalinlikCm: sayi(fantom.kalinlik),
      tumorDerinligiCm: gecerliSayi(fantom.derinlik) ? sayi(fantom.derinlik) : 0,
      boyCm: gecerliSayi(fantom.boy) ? sayi(fantom.boy) : null,
      enCm: gecerliSayi(fantom.en) ? sayi(fantom.en) : null,
      ...(olcuSil ? { olcuSil: true } : {}),
    }, AI_TIMEOUT_MS, "fantom");
    if (r?.durum) {
      // R4-B.2: kutular SUNUCUDA KAYITLI değeri gösterir (R4b-2: boş boy / en → sunucuda ölçü yok → kutular boş). R4b-F.2: yanıt YALNIZ
      // bu bölümün kutularını yazar — öteki bölümde silinmiş değer (taban uzaklığı, lens) geri gelmez
      if (r.durum.fantom) {
        setFantom(BOS_FANTOM);
        for (const a of Object.keys(BOS_FANTOM)) gelenAlanlarRef.current.delete(a);
      }
      durumUygula(r.durum, true);
      setMesaj(t("ai.kalibrasyon.fantom.kaydedildi"));
    }
  };

  const tabanUygula = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Taban Uygula düğmesi bu koşulla (ve kilitliyken) pasif */
    if (mesgul || !gecerliSayi(tabanUzaklik)) return;
    const r = await istek<{ durum: Durum }>("/ai/pro/kalibrasyon/taban", { lensUzaklikCm: sayi(tabanUzaklik) }, AI_TIMEOUT_MS, "taban");
    if (r?.durum) {
      if (r.durum.olculenLensTabanCm != null) {
        setTabanUzaklik(""); // R4-B.2: kutu sunucuda kayıtlı uzaklığı gösterir
        gelenAlanlarRef.current.delete("taban");
      }
      durumUygula(r.durum, true); // R4b-F.2: yalnız bu bölümün kutusu — silinmiş fantom değeri geri gelmez
      setMesaj(t("ai.kalibrasyon.taban.kaydedildi", { cm: cm(r.durum.tabanYukseltmesiCm ?? 0) }));
    }
  };

  const devamEt = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Devam düğmesi aynı koşulla pasif */
    if (mesgul || kilitli) return;
    const r = await istek<{ durum: Durum; kaymaPx: number }>("/ai/pro/kalibrasyon/sahne-yenile", {}, KAMERA_TIMEOUT_MS);
    if (r?.durum) {
      setDurum(r.durum);
      setMesaj(t("ai.kalibrasyon.devam.tamam", { px: r.kaymaPx?.toFixed?.(0) ?? "?" }));
    }
  };

  const isaretDenetle = async () => {
    /* istanbul ignore if -- ULASILAMAZ: İşaretleri denetle düğmesi aynı koşulla pasif */
    if (kilitli || denetleniyor) return;
    yeniEylem("isaret");
    setDenetleniyor(true);
    try {
      const r = await apiPost<{
        isaret: { gecerli: boolean; yazildi: boolean; eylem: string | null };
        image_base64: string | null;
        kareBoyutu: number[] | null;
        durum: Durum;
      } | null>("/ai/pro/kalibrasyon/isaret", {}, null, {
        timeoutMs: KAMERA_TIMEOUT_MS,
        zamanAsimiMesaji: t("ai.kalibrasyon.kareZamanAsimi"),
        silent: true,
        onHttpError: hataYakala,
      });
      if (r) {
        mesajDenetimZamaniRef.current = undefined;
        durumUygula(r.durum);
        mesajDenetimZamaniRef.current = r.durum?.isaret?.zaman ?? null; // TE-14 (b): bu iletinin denetimi
        const zaman = r.durum?.isaret?.zaman ?? null;
        setIsaretKare(
          r.image_base64 && r.kareBoyutu
            ? { b64: r.image_base64, w: r.kareBoyutu[0], h: r.kareBoyutu[1], zaman, saat: denetimSaati(zaman) }
            : null,
        );
        setMesaj(
          r.isaret.yazildi
            ? t("ai.kalibrasyon.isaret.yazildi")
            : r.isaret.gecerli
              ? t("ai.kalibrasyon.isaret.guncel")
              : (r.isaret.eylem ?? t("ai.kalibrasyon.hata")),
        );
      }
    } finally {
      setDenetleniyor(false);
    }
  };

  const ga = durum?.gorusAlani;
  const isr = durum?.isaret;
  const isaretSayili = isr?.gorunen != null && isr?.toplam != null;
  // KA KP11 (istem 112): dosyada son iyi poz var (sürüş onu kullanır) ama SON denetim geçersiz (0 / 9, kalite, yetersiz …) → yeşil "konum
  // hazır" DEĞİL, sarı "son geçerli konum kullanılıyor" + sunucunun neden / eylem metni (kalite kaldıysa `ai.kalite.*` metni).
  const sonGecersiz = !!durum?.gecerli && isr?.gecerli === false;
  // DA-12 (INC-M-3 (2)): sunucu metni "kabin işaretleri bulunamadı" der; işaretler GÖRÜNÜYORSA bu yanlıştır — eksik olan konumun hesabı.
  // Bozuk kalibrasyon dosyasında (`hata`) sunucunun nedeni AYNEN.
  const konumYokMetni = durum && !durum.hata && (isr?.gorunen ?? 0) > 0
    ? t("ai.kalibrasyon.isaret.konumHesaplanmadi")
    : (durum?.hataMetni ?? t("ai.kalibrasyon.durumYok"));
  // İşaret özeti SON denetimindir: kamera sonradan çıkarıldıysa «görünüyor · konum hazır» yazmak yanlış güven verirdi.
  const kameraYok = durum?.kameraBagli === false;
  const isaretMetni = !durum
    ? null
    : isaretSayili && kameraYok
      ? t("ai.kalibrasyon.isaret.durumKameraYok", { n: isr?.gorunen, toplam: isr?.toplam, tarih: tarihSaatMetni(isr?.zaman) })
    : isaretSayili && sonGecersiz
      ? t("ai.kalibrasyon.isaret.durumSonGecerli", { n: isr?.gorunen, toplam: isr?.toplam, neden: isr?.eylem ?? "" })
    : isaretSayili && durum.gecerli // konum hazır = SUNUCU durumu geçerli (son iyi poz kayıtlı) ve son denetim geçersiz değil
      ? t("ai.kalibrasyon.isaret.durumHazir", { n: isr?.gorunen, toplam: isr?.toplam })
      : isaretSayili
        ? t("ai.kalibrasyon.isaret.durumHazirDegil", {
            n: isr?.gorunen,
            toplam: isr?.toplam,
            eylem: isr?.eylem ?? konumYokMetni,
          })
        : t("ai.kalibrasyon.isaret.durumBilinmiyor");
  // KA KP15: "son oynama" notu yalnız son 24 saatteyse (eski oynama temel akışı kalabalıklaştırmasın; kayıt dosyada kalır)
  const oynamaZamani = isr?.sonOynama?.tarih ? Date.parse(String(isr.sonOynama.tarih)) : NaN;
  const oynamaYakin = Number.isFinite(oynamaZamani) && Date.now() - oynamaZamani <= SON_OYNAMA_GOSTERIM_MS;
  // KA KP15: "Numune ayarları" katının başlık özeti (kapalıyken de görülür)
  const numuneOzeti = [
    t("ai.kalibrasyon.numune.ozetTaban", { cm: cm(durum?.tabanYukseltmesiCm ?? 0) }),
    ...(model === "fantom" && durum?.fantom?.kalinlikCm != null ? [t("ai.kalibrasyon.numune.ozetFantom", { kalinlik: cm(durum.fantom.kalinlikCm) })] : []),
  ].join(" · ");
  // TE-14 (a): karenin denetiminden sonra sunucuda BAŞKA denetim varsa (sürüş döngüsü / AI Pro paneli) kare süre dolmadan da eskidir
  const isaretKareEski = isaretKareSuresiDoldu || (!!durum && !!isaretKare && (isr?.zaman ?? null) !== isaretKare.zaman);

  // KA KP15: kare bölümü (kare alınıyor · kare · köşe girişleri · Konum ekle / Doğrula hesapla) — Doğrula temel akışta, kalibrasyon elle katında.
  // INC-B-24 (d): `gunluk` = günlük kartta mı (kart genişliği) yoksa pencerede mi (pencere içeriğinin genişliği).
  const kareBolumu = (gunluk: boolean) => {
    const gosterim = kare ? olcek(gunluk ? genislik : pencereGenislik, kare.genislik, kare.yukseklik) : null;
    return (
      <>
        {aliniyor ? <Bekliyor metin={t("ai.kalibrasyon.kareAliniyor")} testID="kabin-kalibrasyonu-kare-aliniyor" /> : null}
        {kip && kare && gosterim ? (
          <View style={s.group}>
            <Image
              source={{ uri: `data:image/jpeg;base64,${kare.image_base64}` }}
              style={[s.frame, { width: gosterim.w, height: gosterim.h }]}
              accessibilityLabel={t("ai.kalibrasyon.kareEtiketi")}
              testID="kabin-kalibrasyonu-kare"
            />
            {plakaVar ? (
              <Text style={s.note}>{kip === "kalibrasyon" ? t("ai.kalibrasyon.olcuAciklama") : t("ai.kalibrasyon.dogrulaAciklama")}</Text>
            ) : (
              // TE-14 (a): görüntü kalitesi (karanlık / parlak / bulanık) hata DEĞİL, düzeltilebilir durum → sarı; plaka bulunamadı → kırmızı
              <Text style={[s.status, kare.plaka?.neden?.startsWith("kalite:") ? s.warn : s.bad]} testID="kabin-kalibrasyonu-plaka-yok">
                {kare.plaka?.metin ?? t("ai.kalibrasyon.hata")}
              </Text>
            )}
            {kare.isaret?.neden === "hata" && kare.isaret.eylem ? (
              // R4-B.2: işaret pozu beklenmeyen hatayla tazelenemedi → Doğrula son kayıtlı konumla; eylem sarı not (öteki nedenler üst satırda)
              <Text style={[s.status, s.warn]} testID="kabin-kalibrasyonu-isaret-hata">
                {kare.isaret.eylem}
              </Text>
            ) : null}
            {plakaVar
              ? olcum.map((o, i) => (
                  <View key={i} style={s.corner} testID={`kabin-kalibrasyonu-kose-${i}`}>
                    <Text style={s.cornerName}>
                      {i + 1} · {koseAdlari[i]}
                    </Text>
                    <OlcuGirisi
                      birim={t("ai.kalibrasyon.birimCm")}
                      value={o.sol}
                      onChangeText={(v) => setOlcum((p) => p.map((x, j) => (j === i ? { ...x, sol: v } : x)))}
                      ad={t("ai.kalibrasyon.solCm")}
                      accessibilityLabel={`${i + 1} ${koseAdlari[i]} ${t("ai.kalibrasyon.solCm")}`}
                      testID={`kabin-kalibrasyonu-sol-${i}`}
                    />
                    <OlcuGirisi
                      birim={t("ai.kalibrasyon.birimCm")}
                      value={o.on}
                      onChangeText={(v) => setOlcum((p) => p.map((x, j) => (j === i ? { ...x, on: v } : x)))}
                      ad={t("ai.kalibrasyon.onCm")}
                      accessibilityLabel={`${i + 1} ${koseAdlari[i]} ${t("ai.kalibrasyon.onCm")}`}
                      testID={`kabin-kalibrasyonu-on-${i}`}
                    />
                  </View>
                ))
              : null}
            <View style={s.buttons}>
              {kip === "kalibrasyon" ? (
                <Button variant="secondary" label={t("ai.kalibrasyon.konum.ekle")} onPress={konumEkle} disabled={!eklenebilir} testID="kabin-kalibrasyonu-konum-ekle" />
              ) : (
                <Button
                  variant="secondary" label={t("ai.kalibrasyon.dogrulaHesapla")} onPress={() => void dogrula()}
                  disabled={!dogrulanabilir} loading={mesgul} testID="kabin-kalibrasyonu-dogrula"
                />
              )}
              <Button
                variant="ghost" icon={<RefreshCw />} label={t("ai.kalibrasyon.yenidenKare")} onPress={() => void kareAl()}
                disabled={kilitli || aliniyor} testID="kabin-kalibrasyonu-yeniden-kare"
              />
            </View>
          </View>
        ) : null}
      </>
    );
  };

  // UX-039 + UX-082 (istem 136B G5b-3a, B1 AZ): kartta aynı anda "işaretler denetlenmedi — bas", "konum cetvelle yapılmış kalibrasyondan",
  // "Kalibrasyon ESKİ … 1–2 cm sapabilir" ve "Kamera oynamış — kendiliğinden yenilendi" yazıyordu (birbirini yalanlayan iletiler, geçmiş
  // günlük ekranda). Artık TEK durum satırı, öncelikle: eski kalibrasyon (doğruluk uyarısı — "Doğrula") → işaret durumu (KA KP11: son denetim
  // geçersizse sarı "son geçerli konum", yeşil DEĞİL — AYNEN). Kaynak (elle) ve son oynama (geçmiş) "Gelişmiş" katında (Servis'e dek).
  const eskiUyari = !!durum?.gecerli && !!durum.eski;
  const durumSatiri = kameraOynamis ? (
    <Text style={[s.headStatus, s.warn]} testID="kabin-kalibrasyonu-isaret-durum">
      {t("ai.kalibrasyon.isaret.durumKameraOynamis")}
    </Text>
  ) : eskiUyari ? (
    <Text style={[s.headStatus, s.warn]} testID="kabin-kalibrasyonu-eski">
      {t("ai.kalibrasyon.eski", { tarih: tarihSaatMetni(durum?.eskiTarih) })}
    </Text>
  ) : isaretMetni && (isaretSayili || durum?.gecerli) ? (
    // INC-B-24 (b) (Y660): kabin KURULMAMIŞKEN (geçerli değil + işaret sayımı yok) "henüz denetlenmedi — 'İşaretleri denetle'ye basın" satırı
    // ÇİZİLMEZ: o düğme günlük kartta yok (sihirbazın 2. adımında — orada satır AYNEN); tek yönerge kurulum satırı + "Kabini hazırla".
    <Text style={[s.headStatus, durum?.gecerli ? (sonGecersiz || kameraYok ? s.warn : s.good) : s.bad]} testID="kabin-kalibrasyonu-isaret-durum">
      {isaretMetni}
    </Text>
  ) : null;

  /** Satır başı: simge, ad ve altında tek durum satırı (tasarım s. 85–87); düğmeler sağda, dar panelde altta. */
  const satirBasi = (ozet: string | null, dugmeler: ReactNode) => (
    <View style={s.head}>
      <Crosshair color={colors.textSecondary} size={s.icon.width} />
      <View style={s.headText}>
        <Text style={s.title}>{t("ai.kalibrasyon.baslik")}</Text>
        {durumSatiri}
        {ozet ? <Text style={s.note} testID="kabin-kalibrasyonu-numune-ozet">{ozet}</Text> : null}
      </View>
      {dugmeler}
    </View>
  );

  // UX-081 (istem 136B G5b-3a, B1 AZ): hazırlık / seans sürerken (kilitli) kart iki "İşaretleri denetle"den biri (pasif, soluk) + pasif
  // "Doğrula" + "kalibrasyon değiştirilemez" satırıyla tam açıktı — ilk görülene basınca bir şey olmuyordu. Artık kilitliyken kart DURUM
  // SATIRINA katlanır: başlık + durum + doğruluk uyarıları (eski kalibrasyon, fantom kalınlığı eksik); düğme yok — tek "İşaretleri denetle"
  // panelin hazırlık şeridinde (kamera oynamışsa). Yoklama ve `onFantomEksik` sürer (kancalar yukarıda, her çizimde).
  if (kilitli) {
    return (
      <View style={[s.card, !cercevesiz && s.framed]} testID="kabin-kalibrasyonu">
        {satirBasi(null, null)}
        {fantomEksik ? (
          <Text style={[s.status, s.warn]} testID="kabin-kalibrasyonu-fantom-eksik">
            {t("ai.kalibrasyon.fantomEksikKilitli")}
          </Text>
        ) : null}
      </View>
    );
  }

  // UX-094 · UX-095 · Servis · kurulum sihirbazı (istem 136B G5b-3b, B1 İDEAL): kurulum yapan / teknik destek işleri (işaret ayrıntısı,
  // cetvelle doğrulama, elle kalibrasyon, "kalibre etmeden devam", paket, kabin kimliği, kamera oynama geçmişi) günlük karttan "Kabin
  // servisi" penceresine (yeni rota YOK). Günlük kart: başlık + TEK durum satırı + yalnız bir ENGEL varsa onun TEK düğmesi (kurulum yok →
  // "Kabini hazırla" = kurulum sihirbazı; son denetim geçersiz / bilinmiyor → "İşaretleri denetle"; kalibrasyon eski → "Doğrula") +
  // örnek ayarları (günlük ölçü girdisi: altlık, fantom). Doğruluk kapıları ve uçlar AYNEN.
  const kurulumGerekli = !!durum && !durum.gecerli;
  const isaretGunluk = !!durum?.gecerli && isr?.gecerli !== true;
  // DA-20 (G5b3c-DG-2 / PUI-5): engel kalktıysa işaret bölümü yalnız denetim sürerken ve karesi TAZEYKEN kalır — "ESKİ görüntü … basın"
  // uyarısı, durum satırı "hazır" derken süresiz duruyordu.
  const isaretSonucuTaze = isaretGunlukte && (denetleniyor || (!!isaretKare && !isaretKareEski));
  const dogrulaGunluk = eskiUyari;
  // INC-B-31 I18N-1 · INC-B-32 MET-2: neden başına eylem (sürüş → durdurun · STM belirsiz → kart bağlanınca · teyitsiz → doğrulama
  // gelince); açık PENCERENİN içinde yalnız orada gerçekten
  // kilitli olan kurulum sihirbazı anılır (DA-17 GUV-1: "penceredeki işlemler kilitli" deniyordu, öteki düğmeler çalışıyordu). Dördü de "ACİL DURDUR her zaman kullanılabilir".
  const surusEngeli = (testID: string, pencerede = false) => (
    <Text style={[s.status, s.warn]} testID={testID}>
      {pencerede
        ? t("ai.kalibrasyon.servis.pencereKilitli")
        : kilitNedeni === "teyitsiz"
          ? t("ai.kalibrasyon.servis.teyitsizKapali")
          : kilitNedeni === "belirsiz"
            ? t("ai.kalibrasyon.servis.belirsizKapali")
            : t("ai.kalibrasyon.servis.surusteKapali")}
    </Text>
  );
  const mesajSatiri = mesaj ? (
    <Text style={s.status} testID="kabin-kalibrasyonu-mesaj">
      {mesaj}
    </Text>
  ) : null;

  const isaretBolumu = (gunluk: boolean, ileti: ReactNode = null) => {
    const isaretGosterim = isaretKare ? olcek(gunluk ? genislik : pencereGenislik, isaretKare.w, isaretKare.h) : null;
    return (
      <>
        <View style={s.buttons}>
          <Button
            variant="secondary" icon={<ScanLine />} label={t("ai.kalibrasyon.isaret.denetle")} disabled={denetleniyor}
            onPress={() => {
              if (gunluk) setIsaretGunlukte(true);
              void isaretDenetle();
            }}
            testID="kabin-kalibrasyonu-isaret-denetle"
          />
        </View>
        {denetleniyor ? <Bekliyor metin={t("ai.kalibrasyon.isaret.denetleniyor")} testID="kabin-kalibrasyonu-isaret-araniyor" /> : null}
        {ileti}
        {isaretKare && isaretGosterim ? (
          <>
            <Text style={[s.note, isaretKareEski && s.warn]} testID="kabin-kalibrasyonu-isaret-kare-saati">
              {isaretKareEski
                ? t("ai.kalibrasyon.isaret.kareEski", { saat: isaretKare.saat, denetle: t("ai.kalibrasyon.isaret.denetle") })
                : t("ai.kalibrasyon.isaret.kareSaati", { saat: isaretKare.saat })}
            </Text>
            <Image
              source={{ uri: `data:image/jpeg;base64,${isaretKare.b64}` }}
              style={[s.frame, { width: isaretGosterim.w, height: isaretGosterim.h }, isaretKareEski && s.staleFrame]}
              accessibilityLabel={t("ai.kalibrasyon.isaret.kareEtiketi")}
              testID="kabin-kalibrasyonu-isaret-kare"
            />
          </>
        ) : null}
      </>
    );
  };

  // Cetvelle doğrulama (geçerli kalibrasyonda) — kalibrasyon ESKİYKEN günlük kartta (uyarının dediği çare), değilse Serviste.
  const dogrulaBolumu = (gunluk: boolean) => durum?.gecerli ? (
    <>
      <View style={s.buttons}>
        <Button
          variant="secondary" icon={<Ruler />} label={t("ai.kalibrasyon.dogrula")} disabled={aliniyor}
          onPress={() => {
            if (gunluk) setDogrulaGunlukte(true);
            baslat("dogrulama");
          }}
          testID="kabin-kalibrasyonu-dogrula-baslat"
        />
      </View>
      {kip === "dogrulama" ? kareBolumu(gunluk) : null}
      {dogrulama ? (
        <Text style={[s.status, dogrulama.gecti ? s.good : s.bad]} testID="kabin-kalibrasyonu-dogrulama-sonuc">
          {dogrulama.gecti
            ? t("ai.kalibrasyon.dogrulamaGecti", {
                merkez: ondalikMetni(dogrulama.merkezFarkCm, 1),
                farklar: dogrulama.farkCm.map((v, i) => (v == null ? null : `${i + 1}: ${ondalikMetni(v, 1)}`)).filter(Boolean).join(" · "),
                esik: dogrulama.esikCm,
              })
            : t("ai.kalibrasyon.dogrulamaKaldi", {
                merkez: ondalikMetni(dogrulama.merkezFarkCm, 1),
                farklar: dogrulama.farkCm.map((v, i) => (v == null ? null : `${i + 1}: ${ondalikMetni(v, 1)}`)).filter(Boolean).join(" · "),
                esik: dogrulama.esikCm,
              })}
        </Text>
      ) : null}
    </>
  ) : null;

  // Örnek altlığı (taban yükseltmesi) — günlük "Örnek ayarları" katında ve kurulum sihirbazının 4. adımında (ikisi aynı anda açık değil).
  const tabanBolumu = (ileti: ReactNode) => durum?.gecerli ? (
    <Section
      title={t("ai.kalibrasyon.taban.baslik")}
      hint={durum.olculenLensTabanCm != null ? t("ai.kalibrasyon.taban.aciklama", { lens: cm(durum.olculenLensTabanCm) }) : undefined}
      testID="kabin-kalibrasyonu-taban"
    >
      {ileti}
      {durum.olculenLensTabanCm != null ? (
        <>
          <View style={s.fields}>
            <OlcuGirisi
              birim={t("ai.kalibrasyon.birimCm")}
              value={tabanUzaklik}
              onChangeText={setTabanUzaklik}
              ad={t("ai.kalibrasyon.taban.uzaklik")}
              accessibilityLabel={t("ai.kalibrasyon.taban.uzaklik")}
              editable={!mesgul /* R4b-F.2: istek sürerken yazılan yanıtla ezilmesin */}
              testID="kabin-kalibrasyonu-taban-uzaklik"
            />
            <Button
              variant="secondary" size="lg" label={t("ai.kalibrasyon.taban.uygula")} onPress={() => void tabanUygula()}
              disabled={mesgul || !gecerliSayi(tabanUzaklik)} testID="kabin-kalibrasyonu-taban-uygula"
            />
          </View>
          <Text style={s.note} testID="kabin-kalibrasyonu-taban-durum">
            {t("ai.kalibrasyon.taban.durum", { cm: cm(durum.tabanYukseltmesiCm ?? 0) })}
          </Text>
        </>
      ) : (
        <Text style={[s.status, s.bad]}>{t("ai.kalibrasyon.taban.lensYok")}</Text>
      )}
    </Section>
  ) : null;

  const paket = (
    <CabinCalibrationPack
      alan={durum?.alanKalibrasyonu}
      kimlik={durum?.kabinKimligi}
      kilitli={kilitli}
      onDurum={(d) => durumUygula(d as Durum)}
    />
  );

  // KURULUM SİHİRBAZI — bir kez: kamera → işaretler → kör bölge → örnek altlığı → alan kalibrasyonu (adım içerikleri bu karttan; tek kaynak).
  const kurulumAdimlari: KurulumAdimi[] = [
    {
      anahtar: "kamera",
      baslik: t("ai.kalibrasyon.kurulum.kamera.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.kamera.aciklama"),
      eksik: kameraYok,
      // Y190: kamera seçimi AI Pro'da (Ayarlar'da değil) — kart bu makinede (kabin kamerası backend'in makinesinde)
      govde: kabinKamerasiKullanilir() ? (
        <CabinCameraCard />
      ) : (
        <Text style={s.note} testID="kabin-kurulum-kamera-baska">{t("ai.kalibrasyon.kurulum.kamera.baskaBilgisayar")}</Text>
      ),
    },
    {
      anahtar: "isaret",
      baslik: t("ai.kalibrasyon.kurulum.isaret.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.isaret.aciklama"),
      durum: isaretMetni ? { metin: isaretMetni, iyi: !!durum?.gecerli && isr?.gecerli === true && !kameraYok } : null,
      govde: (
        <View
          style={s.group}
          testID="kabin-kurulum-isaret-govde"
          onLayout={(e) => setPencereGenislik(Math.round(e.nativeEvent.layout.width))}
        >
          {isaretBolumu(false, mesajYeri === "isaret" ? mesajSatiri : null)}
        </View>
      ),
    },
    {
      anahtar: "korBolge",
      baslik: t("ai.kalibrasyon.kurulum.korBolge.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.korBolge.aciklama"),
      durum:
        durum?.gecerli && ga?.on
          ? { metin: t("ai.kalibrasyon.gorusAlani", { on: cm(ga.on) }), iyi: true }
          : { metin: t("ai.kalibrasyon.kurulum.korBolge.bilinmiyor"), iyi: false },
    },
    {
      anahtar: "altlik",
      baslik: t("ai.kalibrasyon.kurulum.altlik.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.altlik.aciklama"),
      durum: durum?.gecerli ? null : { metin: t("ai.kalibrasyon.kurulum.altlik.onceIsaret"), iyi: false },
      govde: tabanBolumu(mesajYeri === "taban" ? mesajSatiri : null),
    },
    {
      anahtar: "alan",
      baslik: t("ai.kalibrasyon.kurulum.alan.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.alan.aciklama"),
      govde: paket,
    },
  ];

  const servisIcerigi = (
    <View
      style={s.service}
      testID="kabin-kalibrasyonu-gelismis"
      onLayout={(e) => setPencereGenislik(Math.round(e.nativeEvent.layout.width))}
    >
      <Section title={t("ai.kalibrasyon.servis.isaretBaslik")} hint={t("ai.kalibrasyon.isaret.aciklama")}>
        {/* INC-B-24 (e): pencere AÇIKKEN iki bölüm de burada (günlük kartta ikinci kopya yok) — eylemin sonucu bölümü pencereden kaçırmaz */}
        {isaretBolumu(false)}
        {dogrulaBolumu(false)}
        {/* UX-039 + UX-082: durum satırının AYRINTISI — konumun kaynağı (elle) ve son kamera oynaması (24 sa) burada. */}
        {durum?.gecerli && durum.kaynak === "elle" ? (
          <Text style={s.note} testID="kabin-kalibrasyonu-elle-kaynak">
            {t("ai.kalibrasyon.isaret.elleKalibrasyon", { tarih: tarihSaatMetni(durum.tarih) })}
          </Text>
        ) : null}
        {isr?.sonOynama && oynamaYakin ? (
          <Text style={[s.note, s.warn]} testID="kabin-kalibrasyonu-oynadi">
            {t("ai.kalibrasyon.isaret.oynadi", {
              tarih: tarihSaatMetni(isr.sonOynama.tarih), // `oynamaYakin` ⇒ tarih okunmuş (boş olamaz)
              mm: ondalikMetni(isr.sonOynama.fark_mm ?? 0, 1),
            })}
          </Text>
        ) : null}
        {durum && durum.kaynak !== "isaret" ? (
          durum.gecerli ? (
            <Text style={s.status} testID="kabin-kalibrasyonu-durum">
              {t("ai.kalibrasyon.durumVar", {
                tarih: tarihSaatMetni(durum.tarih),
                n: durum.konumSayisi ?? 0,
                px: ondalikMetni(durum.izdusumHatasiPx ?? 0, 2),
                cm: cm(durum.lensFarkiCm),
              })}
            </Text>
          ) : (
            <Text style={[s.status, s.bad]} testID="kabin-kalibrasyonu-durum">
              {konumYokMetni}
            </Text>
          )
        ) : null}
        {durum?.gecerli && durum.kameraAdi ? (
          <Text style={s.note} testID="kabin-kalibrasyonu-kamera">
            {t("ai.kalibrasyon.kamera", { ad: durum.kameraAdi, vidpid: durum.kameraVidPid ?? "?" })}
          </Text>
        ) : null}
        {durum?.gecerli && ga?.on ? (
          <Text style={s.note} testID="kabin-kalibrasyonu-gorus">
            {t("ai.kalibrasyon.gorusAlani", { on: cm(ga.on) })}
          </Text>
        ) : null}
        {durum?.gecerli && durum.sahneDenetimi === false ? (
          <Text style={[s.status, s.bad]} testID="kabin-kalibrasyonu-sahne-yok">
            {t("ai.kalibrasyon.sahneYok")}
          </Text>
        ) : null}
      </Section>

      {/* UX-095 (KARAR 3): "Kalibre etmeden devam et" Servis'e TAŞINDI, kaldırılmadı — doğruluk kaybını (~1–2 cm) kabul ettiren bir
          tık günlük ekranda durmaz; kendi satırında (elle kalibrasyon katının içinde değil). Sunucu kuralları AYNEN. */}
      {durum?.gecerli ? (
        <Section title={t("ai.kalibrasyon.devam.baslik")} hint={t("ai.kalibrasyon.devam.aciklama")} testID="kabin-kalibrasyonu-devam">
          <View style={s.buttons}>
            <Button variant="secondary" label={t("ai.kalibrasyon.devam.dugme")} onPress={() => void devamEt()} disabled={mesgul} testID="kabin-kalibrasyonu-devam-et" />
          </View>
        </Section>
      ) : null}

      {/* UX-094: elle (cetvelle) kalibrasyon — yalnız işaretler hiç görünmüyorsa; Serviste katlı. */}
      <View style={s.buttons}>
        <Button
          variant="link" icon={elleAcik ? <ChevronDown /> : <ChevronRight />} expanded={elleAcik} onPress={() => setElleAcik((a) => !a)}
          label={elleAcik ? t("ai.kalibrasyon.isaret.elleKapat") : t("ai.kalibrasyon.isaret.elleAc")} testID="kabin-kalibrasyonu-elle-ac"
        />
      </View>
      {elleAcik ? (
        <View style={s.group} testID="kabin-kalibrasyonu-elle">
          <Text style={s.note}>{t("ai.kalibrasyon.isaret.elleAciklama")}</Text>
          <Text style={s.note}>{t("ai.kalibrasyon.aciklama")}</Text>
          <View style={s.buttons}>
            <Button variant="secondary" label={t("ai.kalibrasyon.kalibreEt")} onPress={() => baslat("kalibrasyon")} disabled={aliniyor} testID="kabin-kalibrasyonu-baslat" />
          </View>
          {kip === "kalibrasyon" ? (
            <Section title={t("ai.kalibrasyon.konum.baslik", { n: konumlar.length, asgari })} hint={t("ai.kalibrasyon.konum.ipucu")} testID="kabin-kalibrasyonu-konumlar">
              {konumlar.map((k, i) => (
                <View key={k.kareKimligi} style={s.buttons} testID={`kabin-kalibrasyonu-konum-${i}`}>
                  <Text style={s.status}>{t("ai.kalibrasyon.konum.satir", { n: i + 1, kose: olculen(k.olcum) })}</Text>
                  <Button
                    variant="link" label={t("ai.kalibrasyon.konum.sil")}
                    onPress={() => {
                      setKonumlar((p) => p.filter((_, j) => j !== i));
                      setSonuc(null);
                    }}
                    testID={`kabin-kalibrasyonu-konum-sil-${i}`}
                  />
                </View>
              ))}
              {!kare ? (
                <View style={s.buttons}>
                  <Button
                    variant="secondary" icon={<Camera />} label={t("ai.kalibrasyon.konum.kareAl", { n: konumlar.length + 1 })}
                    onPress={() => void kareAl()} disabled={kilitli || aliniyor} testID="kabin-kalibrasyonu-kare-al"
                  />
                </View>
              ) : null}
            </Section>
          ) : null}

          {kip === "kalibrasyon" ? kareBolumu(false) : null}

          {kip === "kalibrasyon" && konumlar.length > 0 ? (
            <Section title={t("ai.kalibrasyon.lensBaslik")}>
              <View style={s.fields}>
                {(
                  [
                    ["sol", t("ai.kalibrasyon.lens.sol")],
                    ["on", t("ai.kalibrasyon.lens.on")],
                    ["taban", t("ai.kalibrasyon.lens.taban")],
                  ] as const
                ).map(([a, etiket]) => (
                  <OlcuGirisi
                    key={a}
                    birim={t("ai.kalibrasyon.birimCm")}
                    value={lens[a]}
                    onChangeText={(v) => {
                      setLens((p) => ({ ...p, [a]: v }));
                      setSonuc(null);
                    }}
                    ad={etiket}
                    accessibilityLabel={etiket}
                    testID={`kabin-kalibrasyonu-lens-${a}`}
                  />
                ))}
              </View>
              {lensSon && lens.sol === lensSon.sol && lens.on === lensSon.on && lens.taban === lensSon.taban ? (
                <Text style={s.note} testID="kabin-kalibrasyonu-lens-son">
                  {t("ai.kalibrasyon.lensSonKalibrasyondan")}
                </Text>
              ) : null}
              <View style={s.fields}>
                <OlcuGirisi
                  birim={t("ai.kalibrasyon.birimCm")}
                  value={plakaYuk}
                  onChangeText={setPlakaYuk}
                  ad={t("ai.kalibrasyon.plakaYuksekligi")}
                  accessibilityLabel={t("ai.kalibrasyon.plakaYuksekligi")}
                  testID="kabin-kalibrasyonu-plaka-yuksekligi"
                />
                <Button
                  variant="secondary" size="lg" label={t("ai.kalibrasyon.hesapla")} onPress={() => void hesapla()}
                  disabled={konumlar.length < 2} loading={mesgul} testID="kabin-kalibrasyonu-hesapla"
                />
              </View>
            </Section>
          ) : null}

          {sonuc ? (
            <View style={s.group} testID="kabin-kalibrasyonu-sonuc">
              <Text style={[s.status, sonuc.gecerli ? s.good : s.bad]}>
                {sonuc.gecerli ? t("ai.kalibrasyon.sonuc.gecerli") : t("ai.kalibrasyon.sonuc.gecersiz")}
              </Text>
              {sonuc.izdusumHatasiPx != null ? (
                <Text style={s.note} testID="kabin-kalibrasyonu-izdusum">
                  {t("ai.kalibrasyon.sonuc.izdusum", { px: ondalikMetni(sonuc.izdusumHatasiPx, 2), esik: measureText(sonuc.esikler.izdusumPx) })}
                </Text>
              ) : null}
              {sonuc.olcumUyumuMm != null ? (
                <Text style={s.note} testID="kabin-kalibrasyonu-uyum">
                  {t("ai.kalibrasyon.sonuc.uyum", { mm: ondalikMetni(sonuc.olcumUyumuMm, 1), esik: measureText(sonuc.esikler.olcumMm), cm: cm(sonuc.yayilimCm) })}
                </Text>
              ) : null}
              {sonuc.konumlar.map((k, i) => (
                <Text key={i} style={s.note} testID={`kabin-kalibrasyonu-sapma-${i}`}>
                  {t("ai.kalibrasyon.sonuc.konumSapma", {
                    n: i + 1,
                    liste: k.koseSapmasiMm.map((v, j) => (v == null ? `${j + 1}: —` : `${j + 1}: ${ondalikMetni(v, 0)}`)).join(" · "),
                  })}
                </Text>
              ))}
              {sonuc.caprazDogrulamaCm ? (
                <Text style={s.note} testID="kabin-kalibrasyonu-capraz">
                  {t("ai.kalibrasyon.sonuc.capraz", { liste: sonuc.caprazDogrulamaCm.map((v) => cm(v)).join(" / ") })}
                </Text>
              ) : null}
              {sonuc.hesaplananLensCm ? (
                <Text style={[s.note, sonuc.lensUyarisi && s.bad]} testID="kabin-kalibrasyonu-lens">
                  {sonuc.olculenLensCm
                    ? t("ai.kalibrasyon.sonuc.lens", {
                        h: sonuc.hesaplananLensCm.map(cm).join(" / "),
                        o: sonuc.olculenLensCm.map(cm).join(" / "),
                        yatay: cm(sonuc.lensYatayFarkiCm),
                        dikey: cm(sonuc.lensDikeyFarkiCm),
                      })
                    : t("ai.kalibrasyon.sonuc.lensOlcumsuz", { h: sonuc.hesaplananLensCm.map(cm).join(" / ") })}
                </Text>
              ) : null}
              {sonuc.gorusAlani?.onCm != null ? (
                <Text style={s.note} testID="kabin-kalibrasyonu-sonuc-gorus">
                  {t("ai.kalibrasyon.gorusAlani", { on: cm(sonuc.gorusAlani.onCm) })}
                </Text>
              ) : null}
              {sonuc.sahne && !sonuc.sahne.denetim ? <Text style={[s.status, s.bad]}>{t("ai.kalibrasyon.sahneYok")}</Text> : null}
              {sonuc.nedenler.map((n) => (
                <Text key={n.kod} style={[s.status, s.bad]} testID={`kabin-kalibrasyonu-neden-${n.kod}`}>
                  • {n.metin}
                </Text>
              ))}
              {sonuc.gecerli && sonuc.lensUyarisi ? (
                <View style={s.approval}>
                  <Switch value={lensOnay} onValueChange={setLensOnay} testID="kabin-kalibrasyonu-lens-onay" />
                  <Text style={[s.status, s.bad, s.shrink]}>{t("ai.kalibrasyon.sonuc.lensOnay")}</Text>
                </View>
              ) : null}
              {sonuc.gecerli ? (
                <View style={s.buttons}>
                  <Button
                    label={t("ai.kalibrasyon.kaydet")} onPress={() => void kaydet()} disabled={mesgul || (sonuc.lensUyarisi && !lensOnay)}
                    testID="kabin-kalibrasyonu-kaydet"
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {paket}

      <View style={s.buttons}>
        <Button
          variant="secondary" label={t("ai.kalibrasyon.kurulum.yenidenAc")} disabled={surus}
          onPress={() => pencereyeGec("kurulum")}
          testID="kabin-kurulum-yeniden"
        />
      </View>
      {surus ? surusEngeli("kabin-servisi-surus-engeli", true) : null}
    </View>
  );

  const dugmeler = (
    <View style={s.headButtons}>
      {/* KA KP15: "Örnek ayarları" katı (kapalı; özeti durum satırının altında) — örnek tabanı + fantom ayarı (yalnız fantom modeli). */}
      {durum?.gecerli ? (
        <Button
          variant="secondary" icon={<Ruler />} label={t("ai.kalibrasyon.numune.ac")} expanded={numuneAcik}
          onPress={() => setNumuneAcik((a) => !a)} testID="kabin-kalibrasyonu-numune-ac"
        />
      ) : null}
      {/* Servis — kurulum yapan / teknik destek (testID geriye uyum: eski "Gelişmiş" katının açıcısı) */}
      <Button
        variant="link" label={t("ai.kalibrasyon.servis.ac")} accessibilityLabel={t("ai.kalibrasyon.servis.acEtiket")} disabled={surus}
        onPress={() => {
          setIsaretGunlukte(false); // INC-B-24 (e): bölümler pencereye geçer
          setDogrulaGunlukte(false);
          pencereyeGec("servis");
        }}
        testID="kabin-kalibrasyonu-gelismis-ac"
      />
    </View>
  );

  // Günlük kart: ileti basılan düğmenin bölümünde; o bölüm şimdi çizilmiyorsa (kat kapatıldı, denetim sonucu eskidi) genel yerde.
  const isaretAcik = kartta && (isaretGunluk || isaretSonucuTaze);
  const numuneAcikMi = !!durum?.gecerli && numuneAcik && !kurulumAcik;
  const bolumde = { isaret: isaretAcik, taban: numuneAcikMi, fantom: numuneAcikMi && model === "fantom" };
  const iletiYeri = mesajYeri && bolumde[mesajYeri] ? mesajYeri : null;
  const ileti = (yer: MesajYeri) => (kartta && mesaj && iletiYeri === yer ? <View ref={iletiKutusu}>{mesajSatiri}</View> : null);

  return (
    <View
      style={[s.card, !cercevesiz && s.framed]}
      testID="kabin-kalibrasyonu"
      onLayout={(e) => setGenislik(Math.round(e.nativeEvent.layout.width) - 2 * s.card.paddingHorizontal)}
    >
      {satirBasi(durum?.gecerli ? numuneOzeti : null, dugmeler)}
      {/* INC-B-23: pasif düğmelerin nedeni GÖRÜNÜR (yalnız ipucuna yazmak "düğme bozuk" izlenimi verirdi) */}
      {surus ? surusEngeli("kabin-kalibrasyonu-surus-engeli") : null}
      {kurulumGerekli ? (
        <Notice
          tone="warn" text={t("ai.kalibrasyon.kurulum.gerekli")} testID="kabin-kurulum-gerekli"
          action={<Button variant="secondary" label={t("ai.kalibrasyon.kurulum.ac")} onPress={() => pencereyeGec("kurulum")} disabled={surus} testID="kabin-kurulum-ac" />}
        />
      ) : null}
      {isaretAcik ? isaretBolumu(true, ileti("isaret")) : null}
      {(dogrulaGunluk || dogrulaGunlukte) && kartta ? dogrulaBolumu(true) : null}
      {ileti(null)}

      {/* UX-034: fantom kalınlığı yokken hazırlık 120 sn bekleyip "Kabin kalibrasyonu bölümünden girin" diyordu (alan kapalı
          katın içindeydi). Artık eksik ÖNCEDEN söylenir ve kat kendiliğinden açılır. */}
      {fantomEksik ? (
        <Text style={[s.status, s.warn]} testID="kabin-kalibrasyonu-fantom-eksik">
          {t("ai.kalibrasyon.fantomEksik")}
        </Text>
      ) : null}
      {numuneAcikMi ? (
        <View style={s.sample} testID="kabin-kalibrasyonu-numune">
          {tabanBolumu(ileti("taban"))}
          {model === "fantom" ? (
            <Section title={t("ai.kalibrasyon.fantom.baslik")} hint={t("ai.kalibrasyon.fantom.aciklama")} testID="kabin-kalibrasyonu-fantom">
              <View style={s.fields}>
                {(
                  [
                    ["kalinlik", t("ai.kalibrasyon.fantom.kalinlik")],
                    ["derinlik", t("ai.kalibrasyon.fantom.derinlik")],
                    ["boy", t("ai.kalibrasyon.fantom.boy")],
                    ["en", t("ai.kalibrasyon.fantom.en")],
                  ] as const
                ).map(([a, etiket]) => (
                  <OlcuGirisi
                    key={a}
                    birim={t("ai.kalibrasyon.birimCm")}
                    value={fantom[a]}
                    onChangeText={(v) => setFantom((p) => ({ ...p, [a]: v }))}
                    ad={etiket}
                    accessibilityLabel={etiket}
                    editable={!mesgul /* R4b-F.2: istek sürerken yazılan yanıtla ezilmesin */}
                    testID={`kabin-kalibrasyonu-fantom-${a}`}
                  />
                ))}
              </View>
              {ileti("fantom")}
              <View style={s.buttons}>
                <Button
                  variant="secondary" label={t("ai.kalibrasyon.fantom.kaydet")} onPress={() => void fantomKaydet()}
                  disabled={mesgul || !gecerliSayi(fantom.kalinlik)} testID="kabin-kalibrasyonu-fantom-kaydet"
                />
              </View>
            </Section>
          ) : null}
        </View>
      ) : null}

      <CabinService visible={servisAcik} onKapat={servisiKapat} notice={mesajSatiri}>
        {servisIcerigi}
      </CabinService>
      <CabinSetupWizard visible={kurulumAcik} adimlar={kurulumAdimlari} onKapat={kurulumuKapat} />
    </View>
  );
}

function Bekliyor({ metin, testID }: { metin: string; testID: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.buttons} testID={testID}>
      <ActivityIndicator color={colors.accent} />
      <Text style={s.note}>{metin}</Text>
    </View>
  );
}

/**
 * TE-14 (c) (tezgâh 15-12 `kam_14`): ölçü kutusunun birimi yalnız YER TUTUCUDAYDI — dar kutuda "(cm)" kesiliyor ("(cı"), değer
 * yazılınca hiç görünmüyordu. Birim kutuda ayrı ve her zaman görünür; kutu satırda esner (dar ekranda taban `input.minWidth` aynen).
 * BG70: kutunun adı da yalnız yer tutucudaydı → dolunca hangi kutunun ne olduğu görünmüyordu. Ad artık kutunun ÜSTÜNDE ve hep görünür.
 */
function OlcuGirisi({ ad, birim, testID, editable = true, ...p }: {
  ad: string;
  birim: string;
  testID: string;
  value: string;
  onChangeText: (s: string) => void;
  accessibilityLabel: string;
  editable?: boolean;
}) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.field} testID={`${testID}-alan`}>
      <Text style={s.fieldName} testID={`${testID}-ad`}>{ad}</Text>
      <View style={[s.box, !editable && s.boxLocked]} testID={`${testID}-olcu`}>
        <TextInput {...p} disableFullscreenUI editable={editable} style={s.input} keyboardType="decimal-pad" testID={testID} />
        <Text style={s.unit} testID={`${testID}-birim`}>{birim}</Text>
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    card: { gap: d.space.md, paddingVertical: d.space.md, paddingHorizontal: d.layout.pad },
    framed: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    icon: { width: d.control.icon },
    // Dar panelde düğmeler alt satıra iner; ad ve durum ezilmez.
    headText: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, gap: 2 },
    headButtons: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, maxWidth: "100%", alignItems: "center", gap: d.space.xs },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    headStatus: { color: colors.text, fontSize: d.type.small },
    note: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    status: { flexShrink: 1, color: colors.text, fontSize: d.type.body },
    good: { color: colors.good },
    warn: { color: colors.warn },
    bad: { color: colors.dangerText },
    group: { gap: d.space.md },
    service: { gap: d.space.xl },
    sample: { gap: d.space.lg, paddingTop: d.space.md, borderTopWidth: 1, borderTopColor: colors.line },
    buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    fields: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.md },
    corner: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.md },
    cornerName: { alignSelf: "center", minWidth: 90, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    approval: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    shrink: { flex: 1 },
    frame: { borderRadius: radius.control, backgroundColor: colors.media },
    staleFrame: { opacity: 0.4 },
    // DA-50: dar telefonda satır kaysın, kutu 160'ın altına sıkışmasın.
    field: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 160, gap: d.space.sm - 2 },
    fieldName: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    box: {
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.sm,
      minHeight: d.control.input,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
      backgroundColor: colors.background,
    },
    boxLocked: { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
    input: { flexGrow: 1, flexShrink: 1, minWidth: 110, minHeight: d.control.min, padding: 0, color: colors.text, fontSize: d.type.body + 1, fontWeight: "500" },
    unit: { color: colors.textTertiary, fontSize: d.type.small, fontWeight: "500" },
  });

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
 * GELMEZ) · kalibrasyonu başka bilgisayara taşıma (dışa / içe aktarma) + kabin kimliği `KabinKalibrasyonPaketi` bölümünde.
 * KI1 (istem 83, Y381): konum kabinin SABİT işaretlerinden (iki yeşil halka + taban klipsleri) kendiliğinden bulunur — normal ekranda
 * yalnız durum ("Kabin işaretleri: n / N görünüyor · konum hazır"), "İşaretleri denetle" ve işaretli kare. Cetvel kutuları, iki konum,
 * lens, Hesapla / Kaydet, Doğrula ve "kalibre etmeden devam" normal kullanıcıdan KALKTI → "Elle kalibrasyon" açılır bölümünde (yalnız
 * işaretler hiç görünmüyorsa; uçlar geriye uyum için durur). Numune tabanı, fantom ve paket bölümleri AYNEN.
 * G5b-3b (istem 136B, B1 İDEAL — UX-094 / UX-095): günlük kart = başlık + tek durum satırı + yalnız ENGEL varsa onun tek düğmesi + Örnek
 * ayarları; kurulum / servis işleri (işaret ayrıntısı, Doğrula, elle kalibrasyon, kalibre etmeden devam, paket) "Kabin servisi"
 * penceresinde (`KabinServisi`, yeni rota yok); kabin kurulmamışsa "Kabini hazırla" → `KabinKurulumSihirbazi` (5 adım). İstekler, durum
 * ve iletiler bu kartta TEK kaynak.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Crosshair } from "lucide-react-native";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiGet, apiPost, KAMERA_TIMEOUT_MS } from "@/services/apiClient";
import { ondalikMetni } from "@/i18n/dil";
import { measureText } from "@/utils/measureText";
import {
  KabinKalibrasyonPaketi,
  type AlanKalibrasyonuDurumu,
  type KabinKimligiDurumu,
} from "@/components/domain/KabinKalibrasyonPaketi";
import { KabinKamerasiKarti } from "@/components/domain/KabinKamerasiKarti";
import { kabinKamerasiKullanilir } from "@/components/domain/AnalizKosulu";
import { KabinKurulumSihirbazi, type KurulumAdimi } from "@/components/domain/KabinKurulumSihirbazi";
import { KabinServisi, useKabinSurusuNedeni } from "@/components/domain/KabinServisi";
import { tarihSaatMetni } from "@/utils/tarihBicimi";

type Kip = "kalibrasyon" | "dogrulama";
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

export function KabinKalibrasyonuKarti({ model, kilitli = false, onFantomEksik, onKalibrasyonYok, kameraOynamis = false, cercevesiz = false }: {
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
}) {
  const { t } = useTranslation();
  const [durum, setDurum] = useState<Durum | null>(null);
  const [kip, setKip] = useState<Kip | null>(null);
  const [kare, setKare] = useState<Kare | null>(null);
  const [aliniyor, setAliniyor] = useState(false);
  const [olcum, setOlcum] = useState<Olcu[]>(bosOlcu());
  const [konumlar, setKonumlar] = useState<Konum[]>([]);
  const [lens, setLens] = useState({ sol: "", on: "", taban: "" });
  const [plakaYuk, setPlakaYuk] = useState("2");
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const [lensOnay, setLensOnay] = useState(false);
  const [dogrulama, setDogrulama] = useState<Dogrulama | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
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
  const [fantom, setFantom] = useState(BOS_FANTOM);
  const [tabanUzaklik, setTabanUzaklik] = useState("");
  // KK1 f (İ2): son kalibrasyonda ÖLÇÜLEN lens (dile göre ondalık) — kutular boşsa bununla dolar; eşitken "son kalibrasyondan" etiketi
  const [lensSon, setLensSon] = useState<{ sol: string; on: string; taban: string } | null>(null);
  // KI1: işaret denetimi (normal ekran) + eski elle kalibrasyon bölümü (kapalı başlar)
  const [elleAcik, setElleAcik] = useState(false);
  // KA KP15 (istem 112 · Y473): "Numune ayarları" ve "Gelişmiş" katları kapalı başlar; açık / kapalı durumu bellekte (kart açık kaldıkça).
  const [numuneAcik, setNumuneAcik] = useState(false);
  // UX-094 / UX-095 (G5b-3b): eski "Gelişmiş" katı → "Kabin servisi" penceresi; kurulum sihirbazı (kabin hazır değilse "Kabini hazırla")
  const [servisAcik, setServisAcik] = useState(false);
  const [kurulumAcik, setKurulumAcik] = useState(false);
  // INC-B-23 (Y660, YÜKSEK — Y221): donanım AI Pro DIŞINDAN sürülürken / durumu belirsizken (Manuel, Otomatik, başka istemci, modül) bu iki
  // tam ekran pencere AÇILMAZ (düğmeler pasif + neden); açıkken sürüş başlarsa pencere kendi ACİL DURDUR'unu çizer (web) ya da kapanır (native).
  const kilitNedeni = useKabinSurusuNedeni(); // INC-B-31 I18N-1: neden başına doğru eylem metni
  const surus = kilitNedeni !== null;
  const servisiKapat = useCallback(() => setServisAcik(false), []);
  const [denetleniyor, setDenetleniyor] = useState(false);
  const [isaretKare, setIsaretKare] = useState<{ b64: string; w: number; h: number; zaman: string | null; saat: string } | null>(null);
  const [isaretKareSuresiDoldu, setIsaretKareSuresiDoldu] = useState(false);

  /** R4-B.2: kutusuna sunucudan EN AZ BİR KEZ değer gelmiş alanlar (kart açık kaldıkça). */
  const gelenAlanlarRef = useRef(new Set<string>());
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
    if (kilitli) {
      setServisAcik(false);
      setKurulumAcik(false);
    }
  }, [kilitli]);
  const kurulumuKapat = useCallback(() => {
    setKurulumAcik(false);
    void yukle();
  }, [yukle]);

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

  const kareAl = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Kare Al düğmeleri aynı koşulla pasif; baslat kareAl'ı yalnız bu koşul yanlışken çağırır */
    if (kilitli || aliniyor) return;
    setMesaj(null);
    mesajDenetimZamaniRef.current = undefined; // TE-14 (b): yeni eylem → önceki denetim iletisi bağı kalkar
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

  // Numaralar arka uçla AYNI (`sabit_duzlem.KOSE_ADLARI`; görüntüde çizilen 1–4): ön-sol, ön-sağ, arka-sağ, arka-sol.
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

  const istek = async <T,>(yol: string, b: unknown, zaman = AI_TIMEOUT_MS) => {
    setMesgul(true);
    setMesaj(null);
    mesajDenetimZamaniRef.current = undefined; // TE-14 (b): yeni eylem → önceki denetim iletisi bağı kalkar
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
    });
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
    const r = await istek<{ durum: Durum }>("/ai/pro/kalibrasyon/taban", { lensUzaklikCm: sayi(tabanUzaklik) });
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
    setMesaj(null);
    mesajDenetimZamaniRef.current = undefined; // TE-14 (b): yeni eylem → önceki denetim iletisi bağı kalkar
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
  const isaretMetni = !durum
    ? null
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
          {aliniyor ? (
            <View style={styles.satir} testID="kabin-kalibrasyonu-kare-aliniyor">
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.not}>{t("ai.kalibrasyon.kareAliniyor")}</Text>
            </View>
          ) : null}

          {kip && kare && gosterim ? (
            <View style={styles.adimlar}>
              <Image
                source={{ uri: `data:image/jpeg;base64,${kare.image_base64}` }}
                style={{ width: gosterim.w, height: gosterim.h }}
                accessibilityLabel={t("ai.kalibrasyon.kareEtiketi")}
                testID="kabin-kalibrasyonu-kare"
              />
              {plakaVar ? (
                <Text style={styles.not}>{kip === "kalibrasyon" ? t("ai.kalibrasyon.olcuAciklama") : t("ai.kalibrasyon.dogrulaAciklama")}</Text>
              ) : (
                // TE-14 (a): görüntü kalitesi (karanlık / parlak / bulanık) hata DEĞİL, düzeltilebilir durum → sarı; plaka bulunamadı → kırmızı
                <Text style={[styles.not, kare.plaka?.neden?.startsWith("kalite:") ? styles.dikkat : styles.uyari]} testID="kabin-kalibrasyonu-plaka-yok">
                  {kare.plaka?.metin ?? t("ai.kalibrasyon.hata")}
                </Text>
              )}
              {kare.isaret?.neden === "hata" && kare.isaret.eylem ? (
                // R4-B.2: işaret pozu beklenmeyen hatayla tazelenemedi → Doğrula son kayıtlı konumla; eylem sarı not (öteki nedenler üst satırda)
                <Text style={[styles.not, styles.dikkat]} testID="kabin-kalibrasyonu-isaret-hata">
                  {kare.isaret.eylem}
                </Text>
              ) : null}
              {plakaVar
                ? olcum.map((o, i) => (
                    <View key={i} style={styles.koseSatiri} testID={`kabin-kalibrasyonu-kose-${i}`}>
                      <Text style={styles.koseAdi}>
                        {i + 1} · {koseAdlari[i]}
                      </Text>
                      <OlcuGirisi
                        birim={t("ai.kalibrasyon.birimCm")}
                        value={o.sol}
                        onChangeText={(s) => setOlcum((p) => p.map((x, j) => (j === i ? { ...x, sol: s } : x)))}
                        ad={t("ai.kalibrasyon.solCm")}
                        accessibilityLabel={`${i + 1} ${koseAdlari[i]} ${t("ai.kalibrasyon.solCm")}`}
                        testID={`kabin-kalibrasyonu-sol-${i}`}
                      />
                      <OlcuGirisi
                        birim={t("ai.kalibrasyon.birimCm")}
                        value={o.on}
                        onChangeText={(s) => setOlcum((p) => p.map((x, j) => (j === i ? { ...x, on: s } : x)))}
                        ad={t("ai.kalibrasyon.onCm")}
                        accessibilityLabel={`${i + 1} ${koseAdlari[i]} ${t("ai.kalibrasyon.onCm")}`}
                        testID={`kabin-kalibrasyonu-on-${i}`}
                      />
                    </View>
                  ))
                : null}
              <View style={styles.satir}>
                {kip === "kalibrasyon" ? (
                  <TouchableOpacity
                    style={[styles.dugme, !eklenebilir && styles.kilitli]}
                    onPress={konumEkle}
                    disabled={!eklenebilir}
                    accessibilityRole="button"
                    testID="kabin-kalibrasyonu-konum-ekle"
                  >
                    <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.konum.ekle")}</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[styles.dugme, (!dogrulanabilir || mesgul) && styles.kilitli]}
                    onPress={() => void dogrula()}
                    disabled={!dogrulanabilir || mesgul}
                    accessibilityRole="button"
                    testID="kabin-kalibrasyonu-dogrula"
                  >
                    {mesgul ? <ActivityIndicator color="#fff" /> : <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.dogrulaHesapla")}</Text>}
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.dugme, styles.ikincil, (kilitli || aliniyor) && styles.kilitli]}
                  onPress={() => void kareAl()}
                  disabled={kilitli || aliniyor}
                  accessibilityRole="button"
                  testID="kabin-kalibrasyonu-yeniden-kare"
                >
                  <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.yenidenKare")}</Text>
                </TouchableOpacity>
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
    <Text style={[styles.durum, styles.dikkat]} testID="kabin-kalibrasyonu-isaret-durum">
      {t("ai.kalibrasyon.isaret.durumKameraOynamis")}
    </Text>
  ) : eskiUyari ? (
    <Text style={[styles.durum, styles.dikkat]} testID="kabin-kalibrasyonu-eski">
      {t("ai.kalibrasyon.eski", { tarih: tarihSaatMetni(durum?.eskiTarih) })}
    </Text>
  ) : isaretMetni && (isaretSayili || durum?.gecerli) ? (
    // INC-B-24 (b) (Y660): kabin KURULMAMIŞKEN (geçerli değil + işaret sayımı yok) "henüz denetlenmedi — 'İşaretleri denetle'ye basın" satırı
    // ÇİZİLMEZ: o düğme günlük kartta yok (sihirbazın 2. adımında — orada satır AYNEN); tek yönerge kurulum satırı + "Kabini hazırla".
    <Text
      style={[styles.durum, durum?.gecerli ? (sonGecersiz ? styles.dikkat : styles.iyi) : styles.uyari]}
      testID="kabin-kalibrasyonu-isaret-durum"
    >
      {isaretMetni}
    </Text>
  ) : null;

  // UX-081 (istem 136B G5b-3a, B1 AZ): hazırlık / seans sürerken (kilitli) kart iki "İşaretleri denetle"den biri (pasif, soluk) + pasif
  // "Doğrula" + "kalibrasyon değiştirilemez" satırıyla tam açıktı — ilk görülene basınca bir şey olmuyordu. Artık kilitliyken kart DURUM
  // SATIRINA katlanır: başlık + durum + doğruluk uyarıları (eski kalibrasyon, fantom kalınlığı eksik); düğme yok — tek "İşaretleri denetle"
  // panelin hazırlık şeridinde (kamera oynamışsa). Yoklama ve `onFantomEksik` sürer (kancalar yukarıda, her çizimde).
  if (kilitli) {
    return (
      <View style={styles.kutu} testID="kabin-kalibrasyonu">
        <View style={styles.satir}>
          <Crosshair color={colors.primary} size={20} />
          <Text style={styles.baslik}>{t("ai.kalibrasyon.baslik")}</Text>
        </View>
        {durumSatiri}
        {fantomEksik ? (
          <Text style={[styles.not, { color: colors.warning, fontWeight: "600" }]} testID="kabin-kalibrasyonu-fantom-eksik">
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
  // DA-20 (G5b3c-DG-2 / PUI-5): engel kalktıysa işaret bölümü yalnız denetim sürerken ve karesi TAZEYKEN kalır — "⚠ ESKİ görüntü … basın"
  // uyarısı, durum satırı "hazır" derken süresiz duruyordu.
  const isaretSonucuTaze = isaretGunlukte && (denetleniyor || (!!isaretKare && !isaretKareEski));
  const dogrulaGunluk = eskiUyari;
  // INC-B-31 I18N-1 · INC-B-32 MET-2: neden başına eylem (sürüş → durdurun · STM belirsiz → kart bağlanınca · teyitsiz → doğrulama
  // gelince); açık PENCERENİN içinde yalnız orada gerçekten
  // kilitli olan kurulum sihirbazı anılır (DA-17 GUV-1: "penceredeki işlemler kilitli" deniyordu, öteki düğmeler çalışıyordu). Dördü de "ACİL DURDUR her zaman kullanılabilir".
  const surusEngeli = (testID: string, pencerede = false) => (
    <Text style={[styles.not, styles.dikkat]} testID={testID}>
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
    <Text style={styles.durum} testID="kabin-kalibrasyonu-mesaj">
      {mesaj}
    </Text>
  ) : null;

  const isaretBolumu = (gunluk: boolean) => {
    const isaretGosterim = isaretKare ? olcek(gunluk ? genislik : pencereGenislik, isaretKare.w, isaretKare.h) : null;
    return (
      <>
        <View style={styles.satir}>
          <TouchableOpacity
            style={[styles.dugme, denetleniyor && styles.kilitli]}
            onPress={() => {
              if (gunluk) setIsaretGunlukte(true);
              void isaretDenetle();
            }}
            disabled={denetleniyor}
            accessibilityRole="button"
            testID="kabin-kalibrasyonu-isaret-denetle"
          >
            <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.isaret.denetle")}</Text>
          </TouchableOpacity>
        </View>
        {denetleniyor ? (
          <View style={styles.satir} testID="kabin-kalibrasyonu-isaret-araniyor">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.not}>{t("ai.kalibrasyon.isaret.denetleniyor")}</Text>
          </View>
        ) : null}
        {isaretKare && isaretGosterim ? (
          <>
            <Text style={[styles.not, isaretKareEski && styles.dikkat]} testID="kabin-kalibrasyonu-isaret-kare-saati">
              {isaretKareEski
                ? t("ai.kalibrasyon.isaret.kareEski", { saat: isaretKare.saat, denetle: t("ai.kalibrasyon.isaret.denetle") })
                : t("ai.kalibrasyon.isaret.kareSaati", { saat: isaretKare.saat })}
            </Text>
            <Image
              source={{ uri: `data:image/jpeg;base64,${isaretKare.b64}` }}
              style={[{ width: isaretGosterim.w, height: isaretGosterim.h }, isaretKareEski && styles.eskiKare]}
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
      <View style={styles.satir}>
        <TouchableOpacity
          style={[styles.dugme, styles.ikincil, aliniyor && styles.kilitli]}
          onPress={() => {
            if (gunluk) setDogrulaGunlukte(true);
            baslat("dogrulama");
          }}
          disabled={aliniyor}
          accessibilityRole="button"
          testID="kabin-kalibrasyonu-dogrula-baslat"
        >
          <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.dogrula")}</Text>
        </TouchableOpacity>
      </View>
      {kip === "dogrulama" ? kareBolumu(gunluk) : null}
      {dogrulama ? (
        <Text style={[styles.durum, dogrulama.gecti ? styles.iyi : styles.uyari]} testID="kabin-kalibrasyonu-dogrulama-sonuc">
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
  const tabanBolumu = durum?.gecerli ? (
    <View style={styles.adimlar} testID="kabin-kalibrasyonu-taban">
      <Text style={styles.altBaslik}>{t("ai.kalibrasyon.taban.baslik")}</Text>
      {durum.olculenLensTabanCm != null ? (
        <>
          <Text style={styles.not}>{t("ai.kalibrasyon.taban.aciklama", { lens: cm(durum.olculenLensTabanCm) })}</Text>
          <View style={styles.satir}>
            <OlcuGirisi
              birim={t("ai.kalibrasyon.birimCm")}
              value={tabanUzaklik}
              onChangeText={setTabanUzaklik}
              ad={t("ai.kalibrasyon.taban.uzaklik")}
              accessibilityLabel={t("ai.kalibrasyon.taban.uzaklik")}
              editable={!mesgul /* R4b-F.2: istek sürerken yazılan yanıtla ezilmesin */}
              testID="kabin-kalibrasyonu-taban-uzaklik"
            />
            <TouchableOpacity
              style={[styles.dugme, (mesgul || !gecerliSayi(tabanUzaklik)) && styles.kilitli]}
              onPress={() => void tabanUygula()}
              disabled={mesgul || !gecerliSayi(tabanUzaklik)}
              accessibilityRole="button"
              testID="kabin-kalibrasyonu-taban-uygula"
            >
              <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.taban.uygula")}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.not} testID="kabin-kalibrasyonu-taban-durum">
            {t("ai.kalibrasyon.taban.durum", { cm: cm(durum.tabanYukseltmesiCm ?? 0) })}
          </Text>
        </>
      ) : (
        <Text style={[styles.not, styles.uyari]}>{t("ai.kalibrasyon.taban.lensYok")}</Text>
      )}
    </View>
  ) : null;

  const paket = (
    <KabinKalibrasyonPaketi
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
      // Y190: kamera seçimi AI Pro'da (Ayarlar'da değil) — kart bu makinede (kabin kamerası backend'in makinesinde)
      govde: kabinKamerasiKullanilir() ? (
        <KabinKamerasiKarti />
      ) : (
        <Text style={styles.not} testID="kabin-kurulum-kamera-baska">{t("ai.kalibrasyon.kurulum.kamera.baskaBilgisayar")}</Text>
      ),
    },
    {
      anahtar: "isaret",
      baslik: t("ai.kalibrasyon.kurulum.isaret.baslik"),
      aciklama: t("ai.kalibrasyon.kurulum.isaret.aciklama"),
      durum: isaretMetni ? { metin: isaretMetni, iyi: !!durum?.gecerli && isr?.gecerli === true } : null,
      govde: (
        <View
          style={styles.adimlar}
          testID="kabin-kurulum-isaret-govde"
          onLayout={(e) => setPencereGenislik(Math.round(e.nativeEvent.layout.width))}
        >
          {isaretBolumu(false)}
          {mesajSatiri}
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
      govde: tabanBolumu ? (
        <>
          {tabanBolumu}
          {mesajSatiri}
        </>
      ) : null,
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
      style={styles.adimlar}
      testID="kabin-kalibrasyonu-gelismis"
      onLayout={(e) => setPencereGenislik(Math.round(e.nativeEvent.layout.width))}
    >
      <Text style={styles.altBaslik}>{t("ai.kalibrasyon.servis.isaretBaslik")}</Text>
      <Text style={styles.aciklama}>{t("ai.kalibrasyon.isaret.aciklama")}</Text>
      {/* INC-B-24 (e): pencere AÇIKKEN iki bölüm de burada (günlük kartta ikinci kopya yok) — eylemin sonucu bölümü pencereden kaçırmaz */}
      {isaretBolumu(false)}
      {dogrulaBolumu(false)}
      {/* UX-039 + UX-082: durum satırının AYRINTISI — konumun kaynağı (elle) ve son kamera oynaması (24 sa) burada. */}
      {durum?.gecerli && durum.kaynak === "elle" ? (
        <Text style={styles.not} testID="kabin-kalibrasyonu-elle-kaynak">
          {t("ai.kalibrasyon.isaret.elleKalibrasyon", { tarih: tarihSaatMetni(durum.tarih) })}
        </Text>
      ) : null}
      {isr?.sonOynama && oynamaYakin ? (
        <Text style={[styles.not, styles.dikkat]} testID="kabin-kalibrasyonu-oynadi">
          {t("ai.kalibrasyon.isaret.oynadi", {
            tarih: tarihSaatMetni(isr.sonOynama.tarih), // `oynamaYakin` ⇒ tarih okunmuş (boş olamaz)
            mm: ondalikMetni(isr.sonOynama.fark_mm ?? 0, 1),
          })}
        </Text>
      ) : null}
      {durum && durum.kaynak !== "isaret" ? (
        durum.gecerli ? (
          <Text style={styles.durum} testID="kabin-kalibrasyonu-durum">
            {t("ai.kalibrasyon.durumVar", {
              tarih: tarihSaatMetni(durum.tarih),
              n: durum.konumSayisi ?? 0,
              px: ondalikMetni(durum.izdusumHatasiPx ?? 0, 2),
              cm: cm(durum.lensFarkiCm),
            })}
          </Text>
        ) : (
          <Text style={[styles.durum, styles.uyari]} testID="kabin-kalibrasyonu-durum">
            {konumYokMetni}
          </Text>
        )
      ) : null}
      {durum?.gecerli && durum.kameraAdi ? (
        <Text style={styles.not} testID="kabin-kalibrasyonu-kamera">
          {t("ai.kalibrasyon.kamera", { ad: durum.kameraAdi, vidpid: durum.kameraVidPid ?? "?" })}
        </Text>
      ) : null}
      {durum?.gecerli && ga?.on ? (
        <Text style={styles.not} testID="kabin-kalibrasyonu-gorus">
          {t("ai.kalibrasyon.gorusAlani", { on: cm(ga.on) })}
        </Text>
      ) : null}
      {durum?.gecerli && durum.sahneDenetimi === false ? (
        <Text style={[styles.not, styles.uyari]} testID="kabin-kalibrasyonu-sahne-yok">
          {t("ai.kalibrasyon.sahneYok")}
        </Text>
      ) : null}

      {/* UX-095 (KARAR 3): "Kalibre etmeden devam et" Servis'e TAŞINDI, kaldırılmadı — doğruluk kaybını (~1–2 cm) kabul ettiren bir
          tık günlük ekranda durmaz; kendi satırında (elle kalibrasyon katının içinde değil). Sunucu kuralları AYNEN. */}
      {durum?.gecerli ? (
        <View style={styles.adimlar} testID="kabin-kalibrasyonu-devam">
          <Text style={styles.altBaslik}>{t("ai.kalibrasyon.devam.baslik")}</Text>
          <Text style={styles.not}>{t("ai.kalibrasyon.devam.aciklama")}</Text>
          <TouchableOpacity
            style={[styles.dugme, styles.ikincil, mesgul && styles.kilitli]}
            onPress={() => void devamEt()}
            disabled={mesgul}
            accessibilityRole="button"
            testID="kabin-kalibrasyonu-devam-et"
          >
            <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.devam.dugme")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* UX-094: elle (cetvelle) kalibrasyon — yalnız işaretler hiç görünmüyorsa; Serviste katlı. */}
      <TouchableOpacity
        onPress={() => setElleAcik((a) => !a)}
        accessibilityRole="button"
        style={styles.silDugmesi}
        testID="kabin-kalibrasyonu-elle-ac"
      >
        <Text style={styles.baglanti}>{elleAcik ? t("ai.kalibrasyon.isaret.elleKapat") : t("ai.kalibrasyon.isaret.elleAc")}</Text>
      </TouchableOpacity>
      {elleAcik ? (
        <View style={styles.adimlar} testID="kabin-kalibrasyonu-elle">
          <Text style={styles.not}>{t("ai.kalibrasyon.isaret.elleAciklama")}</Text>
          <Text style={styles.not}>{t("ai.kalibrasyon.aciklama")}</Text>
          <View style={styles.satir}>
            <TouchableOpacity
              style={[styles.dugme, aliniyor && styles.kilitli]}
              onPress={() => baslat("kalibrasyon")}
              disabled={aliniyor}
              accessibilityRole="button"
              testID="kabin-kalibrasyonu-baslat"
            >
              <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.kalibreEt")}</Text>
            </TouchableOpacity>
          </View>
          {kip === "kalibrasyon" ? (
            <View style={styles.adimlar} testID="kabin-kalibrasyonu-konumlar">
              <Text style={styles.altBaslik}>{t("ai.kalibrasyon.konum.baslik", { n: konumlar.length, asgari })}</Text>
              <Text style={styles.not}>{t("ai.kalibrasyon.konum.ipucu")}</Text>
              {konumlar.map((k, i) => (
                <View key={k.kareKimligi} style={styles.satir} testID={`kabin-kalibrasyonu-konum-${i}`}>
                  <Text style={styles.durum}>{t("ai.kalibrasyon.konum.satir", { n: i + 1, kose: olculen(k.olcum) })}</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setKonumlar((p) => p.filter((_, j) => j !== i));
                      setSonuc(null);
                    }}
                    accessibilityRole="button"
                    style={styles.silDugmesi}
                    testID={`kabin-kalibrasyonu-konum-sil-${i}`}
                  >
                    <Text style={styles.baglanti}>{t("ai.kalibrasyon.konum.sil")}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {!kare ? (
                <TouchableOpacity
                  style={[styles.dugme, styles.ikincil, (kilitli || aliniyor) && styles.kilitli]}
                  onPress={() => void kareAl()}
                  disabled={kilitli || aliniyor}
                  accessibilityRole="button"
                  testID="kabin-kalibrasyonu-kare-al"
                >
                  <Text style={[styles.dugmeMetni, styles.ikincilMetin]}>{t("ai.kalibrasyon.konum.kareAl", { n: konumlar.length + 1 })}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {kip === "kalibrasyon" ? kareBolumu(false) : null}

          {kip === "kalibrasyon" && konumlar.length > 0 ? (
            <View style={styles.adimlar}>
              <Text style={styles.altBaslik}>{t("ai.kalibrasyon.lensBaslik")}</Text>
              <View style={styles.satir}>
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
                    onChangeText={(s) => {
                      setLens((p) => ({ ...p, [a]: s }));
                      setSonuc(null);
                    }}
                    ad={etiket}
                    accessibilityLabel={etiket}
                    testID={`kabin-kalibrasyonu-lens-${a}`}
                  />
                ))}
              </View>
              {lensSon && lens.sol === lensSon.sol && lens.on === lensSon.on && lens.taban === lensSon.taban ? (
                <Text style={styles.not} testID="kabin-kalibrasyonu-lens-son">
                  {t("ai.kalibrasyon.lensSonKalibrasyondan")}
                </Text>
              ) : null}
              <View style={styles.satir}>
                <Text style={styles.not}>{t("ai.kalibrasyon.plakaYuksekligi")}</Text>
                <TextInput
                  style={styles.giris}
                  keyboardType="decimal-pad"
                  value={plakaYuk}
                  onChangeText={setPlakaYuk}
                  accessibilityLabel={t("ai.kalibrasyon.plakaYuksekligi")}
                  testID="kabin-kalibrasyonu-plaka-yuksekligi"
                />
              </View>
              <TouchableOpacity
                style={[styles.dugme, (konumlar.length < 2 || mesgul) && styles.kilitli]}
                onPress={() => void hesapla()}
                disabled={konumlar.length < 2 || mesgul}
                accessibilityRole="button"
                testID="kabin-kalibrasyonu-hesapla"
              >
                {mesgul ? <ActivityIndicator color="#fff" /> : <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.hesapla")}</Text>}
              </TouchableOpacity>
            </View>
          ) : null}

          {sonuc ? (
            <View style={styles.sonuc} testID="kabin-kalibrasyonu-sonuc">
              <Text style={[styles.durum, sonuc.gecerli ? styles.iyi : styles.uyari]}>
                {sonuc.gecerli ? t("ai.kalibrasyon.sonuc.gecerli") : t("ai.kalibrasyon.sonuc.gecersiz")}
              </Text>
              {sonuc.izdusumHatasiPx != null ? (
                <Text style={styles.not} testID="kabin-kalibrasyonu-izdusum">
                  {t("ai.kalibrasyon.sonuc.izdusum", { px: ondalikMetni(sonuc.izdusumHatasiPx, 2), esik: measureText(sonuc.esikler.izdusumPx) })}
                </Text>
              ) : null}
              {sonuc.olcumUyumuMm != null ? (
                <Text style={styles.not} testID="kabin-kalibrasyonu-uyum">
                  {t("ai.kalibrasyon.sonuc.uyum", { mm: ondalikMetni(sonuc.olcumUyumuMm, 1), esik: measureText(sonuc.esikler.olcumMm), cm: cm(sonuc.yayilimCm) })}
                </Text>
              ) : null}
              {sonuc.konumlar.map((k, i) => (
                <Text key={i} style={styles.not} testID={`kabin-kalibrasyonu-sapma-${i}`}>
                  {t("ai.kalibrasyon.sonuc.konumSapma", {
                    n: i + 1,
                    liste: k.koseSapmasiMm.map((v, j) => (v == null ? `${j + 1}: —` : `${j + 1}: ${v.toFixed(0)}`)).join(" · "),
                  })}
                </Text>
              ))}
              {sonuc.caprazDogrulamaCm ? (
                <Text style={styles.not} testID="kabin-kalibrasyonu-capraz">
                  {t("ai.kalibrasyon.sonuc.capraz", { liste: sonuc.caprazDogrulamaCm.map((v) => cm(v)).join(" / ") })}
                </Text>
              ) : null}
              {sonuc.hesaplananLensCm ? (
                <Text style={[styles.not, sonuc.lensUyarisi && styles.uyari]} testID="kabin-kalibrasyonu-lens">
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
                <Text style={styles.not} testID="kabin-kalibrasyonu-sonuc-gorus">
                  {t("ai.kalibrasyon.gorusAlani", { on: cm(sonuc.gorusAlani.onCm) })}
                </Text>
              ) : null}
              {sonuc.sahne && !sonuc.sahne.denetim ? <Text style={[styles.not, styles.uyari]}>{t("ai.kalibrasyon.sahneYok")}</Text> : null}
              {sonuc.nedenler.map((n) => (
                <Text key={n.kod} style={[styles.not, styles.uyari]} testID={`kabin-kalibrasyonu-neden-${n.kod}`}>
                  • {n.metin}
                </Text>
              ))}
              {sonuc.gecerli && sonuc.lensUyarisi ? (
                <View style={styles.satir}>
                  <Switch value={lensOnay} onValueChange={setLensOnay} testID="kabin-kalibrasyonu-lens-onay" />
                  <Text style={[styles.not, styles.uyari]}>{t("ai.kalibrasyon.sonuc.lensOnay")}</Text>
                </View>
              ) : null}
              {sonuc.gecerli ? (
                <TouchableOpacity
                  style={[styles.dugme, (mesgul || (sonuc.lensUyarisi && !lensOnay)) && styles.kilitli]}
                  onPress={() => void kaydet()}
                  disabled={mesgul || (sonuc.lensUyarisi && !lensOnay)}
                  accessibilityRole="button"
                  testID="kabin-kalibrasyonu-kaydet"
                >
                  <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.kaydet")}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {paket}

      <TouchableOpacity
        onPress={() => {
          setServisAcik(false);
          setKurulumAcik(true);
        }}
        disabled={surus}
        accessibilityRole="button"
        accessibilityState={{ disabled: surus }}
        style={[styles.silDugmesi, surus && styles.kilitli]}
        testID="kabin-kurulum-yeniden"
      >
        <Text style={styles.baglanti}>{t("ai.kalibrasyon.kurulum.yenidenAc")}</Text>
      </TouchableOpacity>
      {surus ? surusEngeli("kabin-servisi-surus-engeli", true) : null}
      {mesajSatiri}
    </View>
  );

  return (
    <View style={styles.kutu} testID="kabin-kalibrasyonu" onLayout={(e) => setGenislik(Math.round(e.nativeEvent.layout.width) - 2 * spacing.md)}>
      <View style={styles.satir}>
        <Crosshair color={colors.primary} size={20} />
        <Text style={[styles.baslik, styles.esnek]}>{t("ai.kalibrasyon.baslik")}</Text>
        {/* Servis › — kurulum yapan / teknik destek (testID geriye uyum: eski "Gelişmiş" katının açıcısı) */}
        <TouchableOpacity
          onPress={() => {
            setIsaretGunlukte(false); // INC-B-24 (e): bölümler pencereye geçer
            setDogrulaGunlukte(false);
            setServisAcik(true);
          }}
          disabled={surus}
          accessibilityRole="button"
          accessibilityLabel={t("ai.kalibrasyon.servis.acEtiket")}
          accessibilityState={{ disabled: surus }}
          style={[styles.silDugmesi, surus && styles.kilitli]}
          testID="kabin-kalibrasyonu-gelismis-ac"
        >
          <Text style={styles.baglanti}>{t("ai.kalibrasyon.servis.ac")}</Text>
        </TouchableOpacity>
      </View>
      {/* INC-B-23: pasif düğmelerin nedeni GÖRÜNÜR (yalnız ipucuna yazmak "düğme bozuk" izlenimi verirdi) */}
      {surus ? surusEngeli("kabin-kalibrasyonu-surus-engeli") : null}
      {durumSatiri}
      {kurulumGerekli ? (
        <View style={styles.adimlar} testID="kabin-kurulum-gerekli">
          <Text style={[styles.not, styles.dikkat]}>{t("ai.kalibrasyon.kurulum.gerekli")}</Text>
          <View style={styles.satir}>
            <TouchableOpacity
              style={[styles.dugme, surus && styles.kilitli]}
              onPress={() => setKurulumAcik(true)}
              disabled={surus}
              accessibilityRole="button"
              accessibilityState={{ disabled: surus }}
              testID="kabin-kurulum-ac"
            >
              <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.kurulum.ac")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {(isaretGunluk || isaretSonucuTaze) && !kurulumAcik && !servisAcik ? isaretBolumu(true) : null}
      {(dogrulaGunluk || dogrulaGunlukte) && !kurulumAcik && !servisAcik ? dogrulaBolumu(true) : null}

      {/* UX-034: fantom kalınlığı yokken hazırlık 120 sn bekleyip "Kabin kalibrasyonu bölümünden girin" diyordu (alan kapalı
          katın içindeydi). Artık eksik ÖNCEDEN söylenir ve kat kendiliğinden açılır. */}
      {fantomEksik ? (
        <Text style={[styles.not, { color: colors.warning, fontWeight: "600" }]} testID="kabin-kalibrasyonu-fantom-eksik">
          {t("ai.kalibrasyon.fantomEksik")}
        </Text>
      ) : null}
      {/* KA KP15: "Örnek ayarları" katı (kapalı; başlıkta özet) — örnek tabanı + fantom ayarı (yalnız fantom modeli). */}
      {durum?.gecerli ? (
        <TouchableOpacity
          onPress={() => setNumuneAcik((a) => !a)}
          accessibilityRole="button"
          style={styles.silDugmesi}
          testID="kabin-kalibrasyonu-numune-ac"
        >
          <Text style={styles.baglanti}>{numuneAcik ? t("ai.kalibrasyon.numune.kapat") : t("ai.kalibrasyon.numune.ac")}</Text>
          <Text style={styles.not} testID="kabin-kalibrasyonu-numune-ozet">{numuneOzeti}</Text>
        </TouchableOpacity>
      ) : null}
      {durum?.gecerli && numuneAcik && !kurulumAcik ? (
        <View style={styles.adimlar} testID="kabin-kalibrasyonu-numune">
          {tabanBolumu}
          {model === "fantom" ? (
            <View style={styles.adimlar} testID="kabin-kalibrasyonu-fantom">
              <Text style={styles.altBaslik}>{t("ai.kalibrasyon.fantom.baslik")}</Text>
              <Text style={styles.not}>{t("ai.kalibrasyon.fantom.aciklama")}</Text>
              <View style={styles.satir}>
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
                    onChangeText={(s) => setFantom((p) => ({ ...p, [a]: s }))}
                    ad={etiket}
                    accessibilityLabel={etiket}
                    editable={!kilitli && !mesgul /* R4b-F.2: istek sürerken yazılan yanıtla ezilmesin */}
                    testID={`kabin-kalibrasyonu-fantom-${a}`}
                  />
                ))}
              </View>
              <TouchableOpacity
                style={[styles.dugme, (kilitli || mesgul || !gecerliSayi(fantom.kalinlik)) && styles.kilitli]}
                onPress={() => void fantomKaydet()}
                disabled={kilitli || mesgul || !gecerliSayi(fantom.kalinlik)}
                accessibilityRole="button"
                testID="kabin-kalibrasyonu-fantom-kaydet"
              >
                <Text style={styles.dugmeMetni}>{t("ai.kalibrasyon.fantom.kaydet")}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {servisAcik || kurulumAcik ? null : mesajSatiri}
      <KabinServisi visible={servisAcik} onKapat={servisiKapat}>
        {servisIcerigi}
      </KabinServisi>
      <KabinKurulumSihirbazi visible={kurulumAcik} adimlar={kurulumAdimlari} onKapat={kurulumuKapat} />
    </View>
  );
}

/**
 * TE-14 (c) (tezgâh 15-12 `kam_14`): ölçü kutusunun birimi yalnız YER TUTUCUDAYDI — dar kutuda "(cm)" kesiliyor ("(cı"), değer
 * yazılınca hiç görünmüyordu. Birim kutunun YANINDA ayrı ve her zaman görünür; kutu satırda esner (geniş kartta uzun yer tutucu sığar,
 * dar ekranda taban `giris.minWidth` aynen). Erişilebilir ad / testID DEĞİŞMEZ.
 * BG70: kutunun adı da yalnız yer tutucudaydı → dolunca hangi kutunun ne olduğu görünmüyordu. Ad artık kutunun ÜSTÜNDE ve hep görünür.
 */
function OlcuGirisi({
  ad,
  birim,
  testID,
  ...p
}: {
  ad: string;
  birim: string;
  testID: string;
  value: string;
  onChangeText: (s: string) => void;
  accessibilityLabel: string;
  editable?: boolean;
}) {
  return (
    <View style={styles.olcuAlani} testID={`${testID}-alan`}>
      <Text style={styles.not} testID={`${testID}-ad`}>{ad}</Text>
      <View style={styles.olcuKutusu} testID={`${testID}-olcu`}>
        <TextInput {...p} style={[styles.giris, styles.olcuGirisi]} keyboardType="decimal-pad" testID={testID} />
        <Text style={styles.birim} testID={`${testID}-birim`}>
          {birim}
        </Text>
      </View>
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
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  baslik: { fontSize: typography.body, fontWeight: "700", color: colors.text },
  esnek: { flex: 1 },
  altBaslik: { fontSize: typography.small, fontWeight: "700", color: colors.text, marginTop: spacing.sm },
  aciklama: { fontSize: typography.small, color: colors.textMuted },
  not: { fontSize: typography.small, color: colors.textMuted },
  durum: { fontSize: typography.small, color: colors.text },
  uyari: { color: colors.danger },
  dikkat: { color: colors.warning },
  eskiKare: { opacity: 0.4 },
  iyi: { color: colors.success },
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
  adimlar: { gap: spacing.sm },
  koseSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap", padding: spacing.xs, borderRadius: radius.sm },
  koseAdi: { fontSize: typography.small, fontWeight: "700", color: colors.text, minWidth: 90 },
  giris: {
    minWidth: 110,
    minHeight: touch.min,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    color: colors.text,
  },
  // TE-14 (c): kutu + birim tek parça (satır kayınca birim kutudan ayrılmaz); kutu satırda esner.
  // DA-50: dar telefonda satır kaysın, kutu 160'ın altına sıkışmasın.
  olcuAlani: { gap: 2, flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 160 },
  olcuKutusu: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  olcuGirisi: { flexGrow: 1, flexShrink: 1 },
  birim: { fontSize: typography.small, fontWeight: "700", color: colors.textMuted },
  baglanti: { color: colors.primary, fontSize: typography.small, fontWeight: "700" },
  // KP-4 B3: konum satırı "Sil" — asgari dokunma hedefi (dokunma hedefi kapısı; görünüm aynı metin bağlantısı)
  silDugmesi: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.xs },
  sonuc: { gap: spacing.xs },
});

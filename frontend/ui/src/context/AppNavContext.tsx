// Author: mertaygn, cglrgrkn
/**
 * AppNavContext — hafif uygulama-içi navigasyon + seçili hasta paylaşımı.
 * ====================================================================
 * PemfApp'te route state'i var ama ekranlar ona erişemiyordu (patient→session
 * stub'unun sebebi). Bu context: navigateTo(route) + seçili hasta'yı paylaşır.
 * Böylece Hastalar ekranından "Seans Başlat" → Kontrol ekranına gidip hastayı
 * seansta kullanabiliriz.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useOperatorOptional } from "@/context/OperatorContext";
import type { RouteKey } from "@/types/domain";
import type { AyarBolumu, GecmisSekmesi } from "@/config/access";
import type { RunMemory } from "@/hooks/useUntouchedValues";
import { ornekKimlikMi, tanitimDeposu, useTanitimDurumu } from "@/tutorial/tourCard";

export interface SelectedPatient {
  id?: string;
  name?: string;
  species?: string;
  /** Kayıttaki ırk: seçili hayvanın satırında türün yanında yazar (tasarım s. 22). */
  breed?: string;
  /** BG2: aynı adlı iki hayvan sahibiyle ayrılır (araştırmada örneğin grubu). */
  owner?: string;
  /** K-b42: kayıttaki yaş (yıl) ve kilo (kg) — belirti formu dolu gelir. */
  age?: string;
  weight?: string;
  /** BG37: kayıttaki "Veteriner iletişim telefonu" (serbest metin; `aranacakNumara` ayıklar) — ağrı sonucunda aranır. */
  vetContact?: string;
  /** INC-A-56 (1) (Y701 · R4a16-GUV-1): KENDİLİĞİNDEN seçimin profili (INC-A-30: ev sahibinde kapsamdaki TEK hayvan). Yalnız O profilde
   *  geçerlidir — profil menüsünden başka profile YERİNDE geçilince seçim YOK sayılır (sahip 2026-08-07: hasta seçilmeden tedavi
   *  başlamaz). BG1: ELLE seçim de seçildiği profile bağlıdır (`SecimHali.hastaProfili`) — bu alan yalnız profili çağıranın bildirdiği yoldur. */
  kendiliginden?: Exclude<import("@/context/UserModeContext").UserMode, null>;
}

/** INC-B-40: Hazır ayar sekmesinin elle yazılabilen alanları. */
export type OtomatikAlan = "freq" | "duty" | "duration" | "intensity";
/** DA-03: Hazır ayar alanlarında DURAN dozun künyesi (istek uçuştayken seçili hedeften farklı olabilir). */
export interface OtomatikDoz {
  hedef: string;
  /** Bu hedef için elle yazılan alanlar. */
  elle: readonly OtomatikAlan[];
  /** Hedefin önerisi HİÇ alınmadı ve cihaza giden alanların hepsi yazılmadı → yazılmayanlar önceki hedefin dozudur. */
  eksik: boolean;
  /** Hedefin literatür karşılığı yok (genel doz) ve cihaza giden alanların hepsi elle yazılmadı → uyarı durur (DA-06). */
  genel: boolean;
  /** Bu dozun "Yoğunluk (kayıt)" metni. */
  yogunluk: string;
}
/** "Öneri alınamadı" satırı. `elle`: yazılan değerler duruyor, yazılmayanlar önceki değerinde; değilse hiçbir şey değişmedi. */
export interface OneriSatiri {
  hedef: string;
  elle: boolean;
}

/**
 * AP-B1 (S-AP.1, sahip 13 Kasım 2026 "Seans sürsün"): Kontrol ekranının BU UYGULAMA OTURUMUNDAKİ belleği — rota / sekme değişince ekran
 * sökülse de son sekme ve AI Pro panelinin seçimleri dönüşte geri gelir. KALICI DEĞİL (diske / hesaba yazılmaz: "profil seçimi kalıcı
 * değil" ilkesi) ve kimlik değişince SİLİNİR (O-A3.6 deseni). Seansın / önizlemenin SÜRÜP SÜRMEDİĞİ bellekten değil sunucudan
 * (`/ai/pro/status`) okunur — bellek yalnız seçimleri taşır.
 */
export interface KontrolHafizasi {
  sekme?: "automatic" | "manual" | "aipro" | "sablon"; // "sablon": SHP-24 Kayıtlı ayarım (B:G7b) — A açtı (B AppNavContext'e yazamaz)
  /** `kimlik` (2.4.5 #53): hedefin, son görüntünün (`olcumVar`) ve süren işin (`suren`) sahibi — başka kimlikte geri GELMEZ. */
  aiPro?: {
    hedefModeli: string; kosulsuz: boolean; frek: number; duration: string; organId: number;
    kimlik?: string; olcumVar?: boolean; calisti?: boolean; suren?: "" | "hazirlik" | "seans";
  };
  /** Y469 (sahip, tezgâh 09-12): Manuel sekmenin "Toplu Uygulama" satırı + bobin seçimi — hasta seçmek için Hastalar'a gidip dönünce SİLİNMEZ. */
  manuel?: { freq: string; duty: string; phase: string; duration: string; secili: number[] };
  /** Göz T3-1: bobinler çalışmaya başladığında kutularda ne yazdığı; «Uygula» yazılmayan değeri bundan tanır. */
  calisan?: RunMemory;
  /**
   * INC-B-40 (1) (Y701 · Y469 gerekçesi): Hazır ayar sekmesinin hedefi, dozu (giriş METİNLERİ) ve kaynak / kanıt satırı. `elle`: elle yazılan
   * alanlar; `bekliyor`: literatür isteği uçuşta — ekran sökülürse dönüşte yeniden istenir (yeni hedef adı + eski doz kalmasın).
   * `doz` (INC-B-46 (1) · DA-03): alanlardaki dozun künyesi — yinelenen istek de alınamazsa seçim buna döner. `satir` (DA-04): "öneri
   * alınamadı" satırı ekrandan çıkıp dönünce de durur.
   */
  otomatik?: {
    hedef: string; freq: string; duty: string; duration: string; intensity: string;
    kaynak: string | null; kanit: "high" | "medium" | "low" | null; elle: OtomatikAlan[]; bekliyor: boolean;
    doz: OtomatikDoz; satir: OneriSatiri | null;
  };
  /** UX-006: Manuel toplu satırın "Gelişmiş ▸" katı (duty / faz) açık mı. */
  gelismisAcik?: boolean;
  /** INC-D-75 (4): Manuel'e yüklenen kayıtlı ayar — "yüklendi, BAŞLAMADI" satırı ve sürüş kipi uyarısı, değerleri gibi ekran sökülünce kalır. */
  yuklenenAyar?: import("@/services/sessionPlans").Sablon | null;
  /** Y469: bobin kartlarının giriş METİNLERİ (bobin no → frekans / duty / faz / süre). */
  bobinKartlari?: Record<number, { freq: string; duty: string; phase: string; duration: string }>;
}

interface AppNavValue {
  navigateTo: (route: RouteKey) => void;
  selectedPatient: SelectedPatient | null;
  setSelectedPatient: (p: SelectedPatient | null) => void;
  /**
   * INC-A-71 (4): silinen hayvanlar (kimlik; kimliksiz eski kayıtta ad) seçiliyse seçimden düşer — hem gerçek seçimden hem tanıtımınkinden
   * (silme isteği sürerken tanıtım açılmış olabilir). "hepsi" = kayıtlı bütün hastalar (örnek hasta değil). Yalnız sağlayıcı varken.
   */
  silinenHastayiBirak?: (silinenler: readonly string[] | "hepsi") => void;
  /** H4-2.2: düzenlenen hayvan ŞU AN hâlâ seçiliyse alanları tazelenir (iki dünyada); yanıt beklenirken başkası seçildiyse o kalır. */
  refreshSelectedPatient?: (p: SelectedPatient) => void;
  /** H4-2.2: seçimin işareti — istekten önce ve sonra AYNIYSA arada kimse seçim yapmamış, seçim düşmemiştir. */
  selectionMark?: () => string;
  /**
   * AI Hub'dan Kontrol ekranına taşınan AI Pro HEDEF MODELİ ön-seçimi (Faz 3, araştırma).
   *
   * Akış: araştırmacı AI Hub'da fantom/petri ANALİZİ yapar, "Bu hedefe AI Pro seansı" der;
   * Kontrol ekranı açılır ve model kartı ZATEN seçili gelir. TEK KULLANIMLIKtır: panel değeri
   * uygulayınca temizler, böylece sonraki ziyaretlerde kullanıcının seçimini EZMEZ.
   *
   * ⚠️ AI Hub burada YALNIZ niyeti taşır; hiçbir `/ai/pro/*` çağrısı yapmaz (otonom onay kapısı
   * yalnız Kontrol → AI Pro panelinde — bkz. aiHubAutoApprovalGate testi).
   */
  aiProModeli: string;
  setAiProModeli: (m: string) => void;
  /** AP-B1: Kontrol belleği (yalnız sağlayıcı varken; yoksa — tek başına çizilen ekran / test — bellek YOK, davranış eskisi). */
  kontrolHafizasi?: MutableRefObject<KontrolHafizasi>;
  /**
   * INC-A-40 X-2: Geçmiş'in AÇILIŞ sekmesi isteği — TEK KULLANIMLIK (Geçmiş açılınca okur ve temizler; menüden sonraki ziyaret varsayılan
   * sekmeyle açılır). Ana Ekran "Son analizler › Tümü" → Analizler. Yalnız sağlayıcı varken. `null` isteği temizler.
   */
  gecmisSekmesiIste?: (sekme: GecmisSekmesi | null) => void;
  /** INC-A-40 X-2: bekleyen açılış sekmesi isteği (yalnız OKUR; Geçmiş açılınca `gecmisSekmesiIste(null)` ile temizler). */
  gecmisIstegiOku?: () => GecmisSekmesi | null;
  /** DA-26: Ayarlar'ın AÇILIŞ bölümü isteği — TEK KULLANIMLIK (`gecmisSekmesiIste` ile aynı desen). */
  ayarBolumuIste?: (bolum: AyarBolumu | null) => void;
  ayarBolumuIstegiOku?: () => AyarBolumu | null;
  /**
   * BG24: kayıt sayfası YENİ KAYIT formu açık gelsin — TEK KULLANIMLIK (sayfa açılınca okur ve `false` ile temizler). `useOpenNewRecord`.
   * DA-46: `returnBack` ise kayıttan sonra isteği yapan ekrana dönülür (`yeniKayitDonusu`: o ekranın rotası; dönüş yoksa null).
   */
  yeniKayitIste?: (acik: boolean, returnBack?: boolean) => void;
  yeniKayitIstegiOku?: () => boolean;
  yeniKayitDonusu?: () => RouteKey | null;
}

/** Bir "dünyanın" (gerçek kullanım ya da TEK bir tanıtım) seçimleri — INC-A-60. */
interface SecimHali {
  hasta: SelectedPatient | null;
  /**
   * BG1: seçimin yapıldığı profil. Hasta / örnek kayıtları profile göre AYRI (SG.G1) → veterinerde seçilen hasta araştırmada seçili kalınca seans
   * araştırma profiline yazılıyor, hekim onu Geçmiş'te göremiyordu. Başka profilde seçim YOK sayılır; o profile dönülünce yine geçerlidir.
   */
  hastaProfili?: import("@/context/UserModeContext").UserMode;
  aiProModeli: string;
}
const BOS_SECIM: SecimHali = { hasta: null, aiProModeli: "" };
/** INC-D-65 / INC-A-71 (4): seçili hayvan silinenlerin içinde mi. */
const silinenSecili = (h: SelectedPatient | null, silinenler: readonly string[] | "hepsi"): boolean => {
  const anahtar = h?.id || h?.name;
  return !!anahtar && (silinenler === "hepsi" ? !ornekKimlikMi(anahtar) : silinenler.includes(anahtar));
};
/** Çağrı anındaki "dünya": 0 = gerçek kullanım, tanıtımda deponun nesli (her açılışta yeni sayı — hiç yinelenmez). */
const dunyaNo = (): number => {
  const { acik, nesil } = tanitimDeposu.durum();
  return acik ? nesil : 0;
};

const AppNavContext = createContext<AppNavValue>({
  navigateTo: () => {},
  selectedPatient: null,
  setSelectedPatient: () => {},
  aiProModeli: "",
  setAiProModeli: () => {},
});

export function AppNavProvider({
  navigateTo,
  children,
  profil,
  route,
}: {
  navigateTo: (route: RouteKey) => void;
  children: React.ReactNode;
  /** DA-46: açık olan ekran — "Hayvan Ekle"den sonra buraya dönülür (verilmezse dönüş yok). */
  route?: RouteKey;
  /** INC-A-56 (1): etkin profil — kendiliğinden seçim yalnız kendi profilinde görünür (verilmezse süzgeç yok: eski çizimler / testler). */
  profil?: import("@/context/UserModeContext").UserMode;
}) {
  /**
   * INC-A-60 (Y707, yayını tıkar): TANITIMIN seçimleri GERÇEKTEN AYRI. Tanıtımda seçilen "Pamuk (örnek)" tanıtım kapanınca seçili kalıyordu
   * → "hasta seçilmeden tedavi başlamaz" kapısı açık geliyor, gerçek seans var olmayan hastaya yazılabiliyordu; önceden seçili gerçek
   * hastanın adı da tanıtımda görünüyordu. Tanıtım açıkken yalnız O tanıtımın (depo `nesil`i) seçimi / belleği okunur ve yazılır; kapanınca
   * AYNI çizimde gerçek seçime dönülür. Kapı: AppNavContext.INCA60.tourChoice.test.tsx.
   */
  const { acik: tanitimAcik, nesil: tanitimNesli } = useTanitimDurumu();
  const [gercekSecim, setGercekSecim] = useState<SecimHali>(BOS_SECIM);
  const [tanitimSecimi, setTanitimSecimi] = useState<SecimHali & { nesil: number }>({ ...BOS_SECIM, nesil: -1 });
  // Gerçek seçim kapanınca geri gelir; tanıtım sırasında (ya da kapanışla aynı anda) PROFİL değiştiyse gelmez → çizim içinde düşürülür
  // (React "önceki çizimden türetilen durum" deseni: çocuklar eski seçimi bir çizimde bile görmez).
  const [tanitimProfili, setTanitimProfili] = useState<{ profil: typeof profil } | null>(null);
  if (tanitimProfili && tanitimProfili.profil !== profil) {
    setGercekSecim(BOS_SECIM);
    setTanitimSecimi({ ...BOS_SECIM, nesil: -1 }); // INC-A-64 (2): Gösterim kipi profil değiştirince örnek seçim de sonraki profile taşınmaz
    setTanitimProfili(null);
  } else if (tanitimAcik !== (tanitimProfili !== null)) {
    setTanitimProfili(tanitimAcik ? { profil } : null);
  }
  const secim = !tanitimAcik ? gercekSecim : tanitimSecimi.nesil === tanitimNesli ? tanitimSecimi : BOS_SECIM;
  const selectionSeq = useRef(0);
  const selectionMark = useCallback(() => `${dunyaNo()}:${selectionSeq.current}`, []);
  const secimYaz = useCallback((yama: Partial<SecimHali>) => {
    const nesil = dunyaNo(); // çağrı ANINDAKİ durum (uçuşta kalan yanıt eski çizimden yazabilir)
    selectionSeq.current += 1;
    if (nesil) setTanitimSecimi((o) => ({ ...(o.nesil === nesil ? o : BOS_SECIM), ...yama, nesil }));
    else if (!ornekKimlikMi(yama.hasta?.id)) setGercekSecim((o) => ({ ...o, ...yama }));
  }, []);
  // `profil` çağıranın ÇİZİLDİĞİ andaki profildir (uçuştaki yanıt profil değiştikten sonra eski işlevle yazarsa eski profile yazar).
  const setSelectedPatient = useCallback(
    (hasta: SelectedPatient | null) => secimYaz({ hasta, hastaProfili: hasta?.kendiliginden ?? profil }), [secimYaz, profil],
  );
  const silinenHastayiBirak = useCallback((silinenler: readonly string[] | "hepsi") => {
    const birak = <T extends SecimHali>(o: T): T => (silinenSecili(o.hasta, silinenler) ? { ...o, hasta: null } : o);
    setGercekSecim(birak);
    setTanitimSecimi(birak);
  }, []);
  const refreshSelectedPatient = useCallback((p: SelectedPatient) => {
    const refresh = <T extends SecimHali>(o: T): T => (o.hasta?.id && o.hasta.id === p.id ? { ...o, hasta: { ...o.hasta, ...p } } : o);
    setGercekSecim(refresh);
    setTanitimSecimi(refresh);
  }, []);
  const setAiProModeli = useCallback((aiProModeli: string) => secimYaz({ aiProModeli }), [secimYaz]);
  const { hasta: hamSecim, hastaProfili, aiProModeli } = secim;
  // INC-A-56 (1) + BG1: seçim başka profilde GEÇERSİZ — AYNI çizimde (profil değişimi Kontrol'ün kapısını bir an bile açmaz).
  const selectedPatient = hastaProfili !== undefined && profil !== undefined && hastaProfili !== profil ? null : hamSecim;
  const gercekHafiza = useRef<KontrolHafizasi>({});
  const tanitimHafizasi = useMemo<MutableRefObject<KontrolHafizasi> & { nesil: number }>(() => ({ nesil: tanitimNesli, current: {} }), [tanitimNesli]);
  const kontrolHafizasi = tanitimAcik ? tanitimHafizasi : gercekHafiza;
  const gecmisIstegi = useRef<Record<number, GecmisSekmesi | null>>({});
  const gecmisSekmesiIste = useCallback((sekme: GecmisSekmesi | null) => {
    gecmisIstegi.current[dunyaNo()] = sekme;
  }, []);
  const gecmisIstegiOku = useCallback(() => gecmisIstegi.current[dunyaNo()] ?? null, []);
  const ayarIstegi = useRef<Record<number, AyarBolumu | null>>({});
  const ayarBolumuIste = useCallback((bolum: AyarBolumu | null) => { ayarIstegi.current[dunyaNo()] = bolum; }, []);
  const ayarBolumuIstegiOku = useCallback(() => ayarIstegi.current[dunyaNo()] ?? null, []);
  // BG24: aynı "dünya" ayrımı (tanıtımdaki istek gerçeğe taşınmaz)
  const yeniKayitIstegi = useRef<Record<number, { returnTo: RouteKey | null } | null>>({});
  const yeniKayitIste = useCallback((acik: boolean, returnBack = false) => {
    yeniKayitIstegi.current[dunyaNo()] = acik ? { returnTo: (returnBack && route) || null } : null;
  }, [route]);
  const yeniKayitIstegiOku = useCallback(() => !!yeniKayitIstegi.current[dunyaNo()], []);
  const yeniKayitDonusu = useCallback(() => yeniKayitIstegi.current[dunyaNo()]?.returnTo ?? null, []);
  // ⚠️ O-A3.6 (2-B incelemesi): seçili hasta KİMLİĞE bağlıdır. Operatör değişince ya da kilitlenince (kimlik düşer) seçim
  // DÜŞER — eskiden kalıyordu: "Kilitle"den sonra önceki hekimin seçtiği hastaya kimliksiz (sahipsiz) analiz/seans
  // başlatılabiliyordu. Kimlik aynı kaldıkça seçim korunur (Kural 2: kimlik oturum e-postası, değişmez). Sağlayıcı yoksa
  // (eski testler) kimlik '' → hiç değişmez. Kapı: screens/__tests__/aiHubIdSwitch.OA36.web.test.tsx.
  const kimlik = (useOperatorOptional()?.operatorEmail || "").toLowerCase();
  const sonKimlik = useRef(kimlik);
  useEffect(() => {
    if (sonKimlik.current === kimlik) return;
    sonKimlik.current = kimlik;
    selectionSeq.current += 1; // H4-2.2: önceki kimliğin uçuştaki kaydı yeni kimliğe seçim kurmaz
    setGercekSecim((o) => ({ ...o, hasta: null }));
    setTanitimSecimi((o) => ({ ...o, hasta: null })); // INC-A-60: tanıtımdaki seçim de düşer; kapanınca eski gerçek seçim geri GELMEZ
    gercekHafiza.current = {}; // AP-B1: önceki hekimin seçimleri yeni kimliğe taşınmaz
  }, [kimlik]);
  // DÜŞÜK fix: value'yu memoize et → her render'da yeni obje üretip tüm useAppNav tüketicilerini
  // gereksiz yere render etme (setSelectedPatient stabil setter, navigateTo stabil prop).
  const value = useMemo(
    () => ({ navigateTo, selectedPatient, setSelectedPatient, silinenHastayiBirak, refreshSelectedPatient, selectionMark, aiProModeli, setAiProModeli, kontrolHafizasi, gecmisSekmesiIste, gecmisIstegiOku, ayarBolumuIste, ayarBolumuIstegiOku, yeniKayitIste, yeniKayitIstegiOku, yeniKayitDonusu }),
    [navigateTo, selectedPatient, setSelectedPatient, silinenHastayiBirak, refreshSelectedPatient, selectionMark, aiProModeli, setAiProModeli, kontrolHafizasi, gecmisSekmesiIste, gecmisIstegiOku, ayarBolumuIste, ayarBolumuIstegiOku, yeniKayitIste, yeniKayitIstegiOku, yeniKayitDonusu],
  );
  return (
    <AppNavContext.Provider value={value}>
      {children}
    </AppNavContext.Provider>
  );
}

export function useAppNav(): AppNavValue {
  return useContext(AppNavContext);
}

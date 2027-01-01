// Author: mertaygn
/**
 * GÖRSEL SAHNE — gezilebilir, oran-kilitli AI görsel galerisi. [AI Hub planı, ADIM 4]
 * ==================================================================================
 * SAHİBİN BİLDİRDİĞİ İKİ ARIZA (2026-09-09), ikisi de burada kapanır:
 *
 * 1. **GİRDİ KAYBOLUYOR** — `AiHubScreen.tsx`'te BEŞ yerde birebir aynı ternary vardı
 *    (`result?.image_base64 ? 'data:…' : imageUri`). Sonuç gelince kullanıcının fotoğrafı
 *    ekrandan siliniyordu. Artık girdi bir SAYFA: her zaman bir çip uzaklıkta.
 * 2. **SONUÇ OKUNMAZ** — `07_combined` 2×3 mozaik; sahne tavanında panel başına ~81 px kalıyor,
 *    gömülü ~12 px metin ~0,35 px'e iniyordu. Artık paneller TEK TEK, tam sahne boyunda
 *    gösteriliyor; tam ekran + kaynak-piksele kilitli zoom okunabilirliği garanti ediyor.
 *
 * ⚠️ ORAN KİLİDİ TEK KAYNAK: kutu `kameraKutusu()` ile AÇIK px olarak hesaplanır ve
 * `aspectRatio` + `maxHeight` ikilisi KULLANILMAZ (maxHeight yüksekliği kırpınca genişlik %100
 * kaldığı için oran yine bozulur). Taban görsel ile üstüne çizilen katman AYNI sayısal kutuyu
 * alır → organ/tümör işaretleri görüntüyle kaymaz. Bu bir tıbbi karar ekranı.
 *
 * ⚠️ TOPLAM YÜKSEKLİK BÜTÇESİ: kontrol satırı sahne tavanından DÜŞÜLÜR. Demo turunda ölçüldü —
 * sahneye tam `useStageHeight()` verilince 700×540'lık launcher penceresinde içerik taştı ve
 * oklar kırpıldı. Kutu yüksekliğini tek başına ölçen bir kapı bu taşmayı YEŞİL geçer (bkz. G11).
 *
 * ⚠️ SARMA YOK: oklar sınırda durur (`clamp`), `(i+1)%n` DEĞİL. 7 panelde "Birleşik"ten sonra
 * "Girdi"ye atlamak, operatörün kaçıncı panelde olduğunu kaybetmesi demektir; sayaç da yalan söyler.
 */
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Image, Modal, PanResponder, StyleSheet, Text, View } from "react-native";
import { ChevronLeft, ChevronRight, Maximize2, Minus, Plus, X } from "lucide-react-native";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { ModalToast } from "@/components/ui/ModalToast";
import { TapGuardLayer, useClosingWindow } from "@/components/ui/TapGuardLayer";
import { useWindowTurn } from "@/hooks/useWindowTurn";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius, touch } from "@/theme/tokens";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { dokunmatikMi } from "@/utils/touchDevice";
import { kameraKutusu, kareOrani } from "@/utils/cameraBox";
import type { SahneSayfasi } from "@/utils/imageStagePages";
import { varsayilanSayfa } from "@/utils/imageStagePages";
import {
  basamakYuzdesi,
  birebirOrani,
  oncekiBasamak,
  sonrakiBasamak,
  zoomBasamaklari,
  zoomSinirla,
} from "@/utils/zoomLadder";
import { useTranslation } from "react-i18next";

/**
 * Kontrol satırının ölçülemediği ilk karedeki TAHMİNİ yüksekliği (px).
 * ⚠️ Gerçek değer `onLayout` ile ölçülür; bu yalnız ilk kare için güvenli bir üst tahmindir
 * (ok satırı `touch.min` + çip satırı `touch.sm` + iki boşluk). Sabit bırakılsaydı çipler iki
 * satıra sardığında bütçe yetmez ve içerik yine taşardı.
 */
export const KONTROL_TAHMINI = touch.min + touch.sm + 16;

/** Kutu çerçevesi (px) — RN border-box olduğu için kutu ölçüsüne EKLENİR (bkz. çizim). */
export const CERCEVE = 1;

/** Kutu bu yüksekliğin altına inmez — tanınmayacak kadar küçük sahne işe yaramaz. */
export const SAHNE_ASGARI = 120;

export interface ImageStageProps {
  /** Gezilecek sayfalar (`sahneSayfalari()` üretir). Boşsa `bos` gösterilir. */
  sayfalar: SahneSayfasi[];
  /** Sahne yüksekliği tavanı — çağıran `useStageHeight()` verir. */
  tavanY: number;
  /**
   * Değişince sayfa indeksi varsayılana DÖNER. Yeni analiz / canlıya geçiş / yeni fotoğraf.
   * ⚠️ Sıfırlanmazsa 7 panelli bir analizden 2 sayfalı bir sonuca geçince indeks aralık
   * dışında kalır ve ekran boşalır; ayrıca eski sonucun izi yeni analizde görünür.
   */
  sifirlaAnahtari?: string | number | null;
  /** Görsel yokken gösterilecek düğüm. */
  bos?: ReactNode;
  /**
   * Taban görselin ÜSTÜNE çizilen katman. AYNI sayısal kutuyu alır (organ işareti hizası) + gösterilen sayfa (numaralar girdinin üstüne çizilmez).
   * Tam ekranda bir kez daha, oradaki görselin boyuyla çizilir; görselle birlikte büyür ve kayar.
   * ⚠️ `{width:'100%',height:'100%'}` VERMEYİN — kap oran-kilitsiz kalırsa işaretler kayar.
   */
  ustKatman?: (kutu: { width: number; height: number }, sayfa: SahneSayfasi, /** Gösterilen görüntünün kendi boyutu; ölçülene dek null. */ kaynak: { w: number; h: number } | null) => ReactNode;
  /** Sayfa seçiminin satırında, büyütün solunda duran düğme (tek sayfada satır yoktur → çizilmez). */
  eylem?: ReactNode;
  testID?: string;
}

export function ImageStage({ sayfalar, tavanY, sifirlaAnahtari, bos, ustKatman, eylem, testID = "gorsel-sahne" }: ImageStageProps) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { control } = useDesign();
  const [indeks, setIndeks] = useState(() => varsayilanSayfa(sayfalar));
  const [kapW, setKapW] = useState(0);
  const [kontrolY, setKontrolY] = useState(KONTROL_TAHMINI);
  const [tamEkran, setTamEkran] = useState(false);
  const tamEkraniKapat = useCallback(() => setTamEkran(false), []);
  const [durdurmaYeri, setDurdurmaYeri] = useState(0); // web'de kabuğun çubuğu görüntünün altını örtmesin
  const tamEkranCizilir = useCloseDialogOnDrive(tamEkran, tamEkraniKapat); // DA-35 (K-d53)
  const closing = useClosingWindow(tamEkranCizilir);
  const turn = useWindowTurn(tamEkranCizilir, closing);
  const [zoom, setZoom] = useState(1);

  const adet = sayfalar.length;

  // ⚠️ YENİ ANALİZ → VARSAYILAN SAYFAYA DÖN. Sayfa listesi değişince indeks aralık dışında da
  // kalabilir; ikisi tek imzada toplanır.
  //
  // ⚠️ `useEffect` DEĞİL, RENDER SIRASINDA sıfırlanır (React'in "prop değişince state'i ayarla"
  // deseni). Efektle yapılsaydı ARADA BİR KARE eski sayfa çizilirdi: canlı kameraya geçerken
  // önceki analizin overlay'i bir kare boyunca görünür kalır — `catOrganLiveResidue` kapısının
  // tam olarak yasakladığı şey. Ayrıca efekt içinde setState zincirleme render uyarısı üretir.
  const imza = `${sifirlaAnahtari ?? ""}|${adet}`;
  const [oncekiImza, setOncekiImza] = useState(imza);
  if (imza !== oncekiImza) {
    setOncekiImza(imza);
    setIndeks(varsayilanSayfa(sayfalar));
    setTamEkran(false);
    setZoom(1);
  }

  const guvenliIndeks = adet > 0 ? Math.min(Math.max(indeks, 0), adet - 1) : 0;
  const sayfa = sayfalar[guvenliIndeks];

  // ⚠️ BOYUTU BİLİNMEYEN SAYFAYI ÖLÇ (panelsiz modüllerin "Girdi" sayfası: yerel dosya, sunucu
  // bir şey bildirmiyor). Ölçülmezse kutu yön varsayılanına (4:3) düşer ve dikey bir telefon
  // fotoğrafı kutunun ~%44'ünü boş bırakır — sonuç panellerinin yanında bozuk görünür.
  //
  // ⚠️ `Image.getSize` DENENDİ VE TERK EDİLDİ: RN'in iOS uygulaması `ImageViewManager.getSize`
  // native modülüne dayanıyor ve o yoksa SENKRON FIRLATIYOR ("Cannot read properties of
  // undefined (reading 'then')") — testlerde tüm sahneyi çökertti; `try/catch` de yetmedi,
  // çünkü sahte modül hatayı SONRAKİ TICK'te atıyor. Üstelik test ortamında sahteyle ölçülen
  // bir kapı hiçbir şey kanıtlamazdı.
  //
  // ⚠️ YERİNE `onLoad`: çizilen görselin KENDİ yükleme olayı. Native modül gerektirmez (tarayıcı
  // aşağıda ayrıca ölçer) ve testte `fireEvent(gorsel, "load", …)` ile GERÇEKTEN sürülebilir. Bedeli tek
  // kare: ilk çizim yön varsayılanında, yükleme bitince oran düzelir (`contain` olduğu için
  // o karede de görüntü BOZULMAZ, yalnız kenarda boşluk kalır).
  const [olculen, setOlculen] = useState<Record<string, { w: number; h: number }>>({});
  // ⚠️ KİMLİĞİ SABİT (2.4.5 #26): react-native-web her YENİ `onLoad` işlevinde görüntüyü baştan yükler; canlı veri ekranı saniyede birkaç kez
  // çizdirir. Ölçü ADRESE bağlıdır: yeni fotoğraf eskisinin ölçüsünü almaz, aynı fotoğrafın öteki sayfası baştan ölçülmez.
  const olculecek = sayfa && !sayfa.image_w ? sayfa.uri : "";
  const olcuYaz = useCallback((w?: number, h?: number) => {
    if (w && h && w > 0 && h > 0) setOlculen((o) => ({ ...o, [olculecek]: { w, h } }));
  }, [olculecek]);
  const olcumAl = useCallback((e: { nativeEvent: { source?: { width?: number; height?: number } } }) => olcuYaz(e.nativeEvent.source?.width, e.nativeEvent.source?.height), [olcuYaz]);
  // ⚠️ TARAYICIDA `onLoad` ÖLÇÜ VERMEZ: react-native-web onu görüntü çözüldükten sonra çağırır, tarayıcı o sırada olayın hedefini boşaltmıştır.
  // Ölçü görüntünün kendisinden okunur (telefon uygulamasında `Image` kurucusu yoktur).
  useEffect(() => {
    const Yukleyici = (globalThis as { Image?: new () => HTMLImageElement }).Image;
    if (!olculecek || !Yukleyici) return;
    const goruntu = new Yukleyici();
    goruntu.onload = () => olcuYaz(goruntu.naturalWidth, goruntu.naturalHeight);
    goruntu.src = olculecek;
    return () => { goruntu.onload = null; };
  }, [olculecek, olcuYaz]);

  // ⚠️ TAVANI HESABIN İÇİNE VER: `Math.min(tavan, kutu.height)` ile SONRADAN kırpmak yüksekliği
  // kırpıp genişliği bırakır → oran yine bozulur (`aspectRatio + maxHeight` tuzağının ikizi).
  // Tek sayfada kontrol satırı yoktur (büyüt düğmesi görüntünün köşesinde) → yeri görüntüye kalır.
  const icTavan = Math.max(SAHNE_ASGARI, adet > 1 ? tavanY - kontrolY : tavanY);
  const _olcu = olculen[olculecek];
  const oran = kareOrani(
    { image_w: sayfa?.image_w ?? _olcu?.w, image_h: sayfa?.image_h ?? _olcu?.h },
    false,
  );
  const kutu = kapW > 0 ? kameraKutusu(kapW, oran, icTavan, 1) : null;

  // ⚠️ `basamaklar` ve `birebir` AYNI girdiden türer — etiket "son basamak tam sayı değilse
  // 1:1'dir" diye TAHMİN etmez (3000/600 = 5,0 gibi tam sayılı bir 1:1'i "%500" yazıyordu).
  // ⚠️ ÖLÇÜLEN BOYUT ZOOM MERDİVENİNE DE GİRER: yerel dosya gerçekten o çözünürlükte, dolayısıyla
  // 1:1 basamağı onun için de anlamlıdır. (4096 px doku sınırı kontrolü zaten merdivende.)
  const kaynakW = sayfa?.image_w ?? _olcu?.w;
  const kaynakH = sayfa?.image_h ?? _olcu?.h;
  const kaynakBoyu = kaynakW && kaynakH ? { w: kaynakW, h: kaynakH } : null;
  // ⚠️ `useMemo` YOK — bu iki hesap birkaç aritmetik işlem; elle memolamak React Compiler'ın
  // bileşeni optimize etmesini tamamen ENGELLİYORDU (lint: "memoization could not be preserved").
  // ══════════════════════════════════════════════════════════════════════════════════════════
  // TAM EKRAN GÖRÜNTÜLEYİCİ
  // ⚠️ TABAN ÖLÇÜ TAM EKRAN GÖRÜNÜMÜNDEN GELİR, satır içi kutudan DEĞİL. Satır içi kutu
  // kullanıldığında tam ekran "sığdırılmış" olmuyordu: görsel ekranın ortasında küçük duruyor ve
  // %200'e basınca gözle fark edilmiyordu (sahip bildirimi: "100'de de 200'de de aynı").
  // Artık %100 = EKRANA SIĞDIR, üst basamaklar oradan büyür.
  // ══════════════════════════════════════════════════════════════════════════════════════════
  const [gorunum, setGorunum] = useState({ w: 0, h: 0 });
  const [kaydirma, setKaydirma] = useState({ x: 0, y: 0 });
  const tamAlanRef = useRef(null);
  // ⚠️ "EN SON DEĞER" REF'LERİ: tekerlek dinleyicisi ve  bir kez kurulur; kapanışta
  // eski state'i görmemeleri için güncel değerler ref'te tutulur. ⚠️ Yazma RENDER SIRASINDA
  // DEĞİL EFEKTTE olur — React Compiler render sırasında ref yazmayı yasaklıyor (lint hatası).
  const zoomRef = useRef(1);
  const kaydirmaRef = useRef({ x: 0, y: 0 });
  const baslangicRef = useRef({ x: 0, y: 0 });
  const tamTabanRef = useRef<{ width: number; height: number } | null>(null);

  const tamTaban = gorunum.w > 0 && gorunum.h > 0 ? kameraKutusu(gorunum.w, oran, gorunum.h, 1) : kutu;
  const tamOlcu = tamTaban
    ? { width: Math.round(tamTaban.width * zoom), height: Math.round(tamTaban.height * zoom) }
    : null;

  const kayma = [{ translateX: kaydirma.x }, { translateY: kaydirma.y }];

  // ⚠️ KAYDIRMA SINIRLANIR: aksi hâlde görsel ekrandan tamamen çıkıp "kayboluyor" sanılır.
  // Görsel görünümden küçükse kaydırma SIFIRDIR (ortada durur).
  const sinirla = (n: { x: number; y: number }, olcu: { width: number; height: number } | null) => {
    if (!olcu) return { x: 0, y: 0 };
    const sx = Math.max(0, (olcu.width - gorunum.w) / 2);
    const sy = Math.max(0, (olcu.height - gorunum.h) / 2);
    return { x: Math.min(sx, Math.max(-sx, n.x)), y: Math.min(sy, Math.max(-sy, n.y)) };
  };
  // KP-7 B (Y242): ref'in İLK değeri gerçek `sinirla`. Eski `() => ({ x: 0, y: 0 })` yer tutucusu hiç çağrılamıyordu — sürükleme
  // `tamTabanRef` boşken döner ve iki ref AYNI efektte eşitlenir — ölü kod silindi (davranış aynı).
  const sinirlaRef = useRef(sinirla);

  const merdiven = { kaynakW: sayfa?.bolumBuyuk ? null : kaynakW, kaynakH, kutuW: tamTaban?.width ?? 0 };
  const basamaklar = zoomBasamaklari(merdiven);
  const birebir = birebirOrani(merdiven);

  // ⚠️ REF'LER EFEKTTE EŞİTLENİR (render sırasında DEĞİL): tekerlek dinleyicisi ve `PanResponder`
  // bir kez kurulur; kapanışta eski state'i görmemeleri için en son değerleri buradan okurlar.
  // Bağımlılık dizisi YOK — her render sonrası eşitlenir.
  useEffect(() => {
    zoomRef.current = zoom;
    kaydirmaRef.current = kaydirma;
    tamTabanRef.current = tamTaban;
    sinirlaRef.current = sinirla;
  });

  const yuzde = basamakYuzdesi(zoom);
  /** Zoom'u sınırlar içinde değiştirir ve kaydırmayı yeni ölçeğe göre toparlar. */
  const zoomla = (yeni: number) => {
    const z = zoomSinirla(yeni, birebir, basamaklar);
    setZoom(z);
    if (tamTaban) {
      setKaydirma((k) => sinirla(k, { width: tamTaban.width * z, height: tamTaban.height * z }));
    }
  };

  // ⚠️ FARE TEKERLEĞİ = YAKINLAŞTIRMA (sahip isteği: "farenin scrolluyla yakınlaştırıp
  // uzaklaştıramaz mıyım, daha kullanıcı dostu olmaz mı"). RN'de `onWheel` PROP'U YOKTUR;
  // web'de DOM düğümüne doğrudan bağlanır. `passive: false` ŞART, yoksa `preventDefault`
  // yok sayılır ve sayfa tekerlekle kayar.
  // ⚠️ Native'de sessizce atlanır (düğüme `addEventListener` yoktur) — düğmeler zaten var.
  useEffect(() => {
    if (!tamEkran) return;
    const dugum = tamAlanRef.current as unknown as {
      addEventListener?: (t: string, f: (e: WheelEvent) => void, o?: AddEventListenerOptions) => void;
      removeEventListener?: (t: string, f: (e: WheelEvent) => void) => void;
    } | null;
    if (!dugum?.addEventListener) return;
    const f = (e: WheelEvent) => {
      e.preventDefault();
      zoomla(zoomRef.current * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    };
    dugum.addEventListener("wheel", f, { passive: false });
    return () => dugum.removeEventListener?.("wheel", f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tamEkran, tamTaban?.width, tamTaban?.height, birebir]);


  // ⚠️ SÜRÜKLEYEREK GEZ: yakınlaştırıldığında görüntünün her yerine erişilebilmeli. İç içe
  // `ScrollView` yerine `transform` kullanıldığı için kaydırmayı bu sağlar.
  // ⚠️  baslatici ile BIR KEZ kurulur:  render sirasinda ref
  // okumak olur ve React Compiler bunu uyarir.
  const [tasiyici] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2,
      onPanResponderMove: (_e, g) => {
        const t = tamTabanRef.current;
        if (!t) return;
        const z = zoomRef.current;
        setKaydirma(
          sinirlaRef.current({ x: baslangicRef.current.x + g.dx, y: baslangicRef.current.y + g.dy },
            { width: t.width * z, height: t.height * z }),
        );
      },
      onPanResponderGrant: () => {
        baslangicRef.current = kaydirmaRef.current;
      },
    }),
  );

  if (adet === 0) return <>{bos ?? null}</>;

  const git = (yon: -1 | 1) => {
    // ⚠️ CLAMP, SARMA DEĞİL (yukarıdaki gerekçe).
    setIndeks((i) => Math.min(Math.max(i + yon, 0), adet - 1));
    setZoom(1);
  };

  const gorsel = (kutuOlcu: { width: number; height: number }, anahtar: string) => (
    <Image
      // ⚠️ AÇIK SAYISAL KUTU — `{width:'100%',height:'100%'}` DEĞİL: üst katman da aynı sayıları
      // alır, böylece işaret hizası korunur.
      source={{ uri: sayfa.uri }}
      style={{ width: kutuOlcu.width, height: kutuOlcu.height }}
      resizeMode="contain"
      // ⚠️ Yalnız boyutu BİLİNMEYEN sayfa için ölçüm alınır; sunucu bildirdiyse ona dokunulmaz
      // (sunucunun boyutu KODLANAN kareye aittir ve oran kilidinin tek kaynağıdır).
      onLoad={sayfa.image_w ? undefined : olcumAl}
      testID={`${testID}-gorsel-${anahtar}`}
      accessibilityLabel={t("kabuk.gorsel.panel", { ad: sayfa.ad })}
    />
  );

  const buyut = (
    <IconButton
      label={t("kabuk.gorsel.tamEkran")}
      accessibilityHint={t("kabuk.gorsel.tamEkranIpucu")}
      onPress={() => {
        setTamEkran(true);
        setZoom(1);
      }}
      style={adet > 1 ? null : styles.kosede}
      testID={`${testID}-tam-ekran`}
    >
      <Maximize2 color={colors.text} size={control.icon} />
    </IconButton>
  );

  return (
    // ⚠️ ÖLÇÜM BURADA, İÇ KAPTA DEĞİL — SAHADA ÖLÇÜLEN ARIZA (2026-09-12, sahip bildirimi):
    // görsel HİÇ çizilmiyordu, modülü kapatıp açınca geliyordu. Sebep: ölçülen iç kap
    // (`styles.kap`) sonuç gelene kadar BOŞ ve yüksekliği 0 olan bir kutuydu; ilk
    // `ResizeObserver` geri çağrısı kaçırıldığında genişlik 0'da kalıyor ve `kutu` null
    // olduğu için EKRANA HİÇBİR ŞEY çizilmiyordu. Bu dış kap kontrol satırını içerdiği için
    // HER ZAMAN gerçek bir boyuta sahiptir; ölçüm kaçmaz.
    // ⚠️ Döngü yok: kutunun genişliği daima ölçülen genişlikten KÜÇÜK EŞİTTİR
    // (`kameraKutusu` yüksekliği kapa göre sınırlar), dolayısıyla dış kabı büyütemez.
    <View
      testID={testID}
      style={styles.dis}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
          // ⚠️ HER ÖLÇÜMDE GÜNCELLENİR — "yalnız ilk ölçüm" DEĞİL. `AiProPanel`de ölç → daralt →
          // ölç döngüsünü önlemek için ilk ölçüm kilitleniyor; oradaki gerekçe ÖLÇÜLEN kabın
          // KENDİSİNİN daralmasıydı. Burada ölçülen kap `width: "100%"` ve kutu onun ÇOCUĞU →
          // kutunun genişliği ölçülen genişliği ETKİLEYEMEZ, dolayısıyla döngü yok.
          // ⚠️ Kilitli bırakılsaydı pencere yeniden boyutlandığında (launcher penceresi, cihaz
          // yan yatması) `useStageHeight` yüksekliği CANLI daraltırken genişlik ESKİ değerde
          // kalır → kutu yatayda taşar ya da kenarda boşluk bırakır. Sahnenin canlı olması bu
          // bileşenin var oluş gerekçelerinden biri.
        if (w > 0) setKapW((eski) => (Math.abs(eski - w) >= 1 ? w : eski));
      }}
    >
      <View style={styles.kap}>
        {kutu ? (
          // ⚠️ ÇERÇEVE GENİŞLİĞE EKLENİR, İÇİNDEN GİTMEZ. React Native'de kutu modeli
          // `border-box`: `width: K` + `borderWidth: 1` verirsen İÇ ALAN K-2 olur ve K
          // genişliğindeki görsel her kenardan 1 px KIRPILIR (`overflow: hidden`). Kırpılan
          // sadece bir çizgi ama sözleşme "taban görsel ile üst katman AYNI sayısal kutuyu alır"
          // diyor; iç alanın 2 px küçük olması o sözleşmeyi sessizce bozardı.
          <View
            style={[styles.kutu, { width: kutu.width + CERCEVE * 2, height: kutu.height + CERCEVE * 2 }]}
            testID={`${testID}-kutu`}
          >
            {gorsel(kutu, "sahne")}
            {ustKatman?.(kutu, sayfa, kaynakBoyu)}
          </View>
        ) : (
          // ⚠️ ÖLÇÜM GELMEDEN DE GÖRSEL ÇİZİLİR — "hiçbir şey gösterme" KABUL EDİLEMEZ.
          // Sahada tam bu yaşandı: ölçüm kaçınca ekranda görsel YOKTU ve kullanıcı analizin
          // çalışmadığını sandı. Bu dalda oran kilidi YOK (kutu bilinmiyor), yalnız yükseklik
          // sınırlı: `contain` olduğu için görüntü BOZULMAZ, en fazla kenarda boşluk kalır.
          // Ölçüm gelir gelmez yukarıdaki oran-kilitli dala geçilir.
          <View style={[styles.kutu, styles.olcumsuz, { height: icTavan }]} testID={`${testID}-kutu-olcumsuz`}>
            <Image
              source={{ uri: sayfa.uri }}
              style={styles.olcumsuzGorsel}
              resizeMode="contain"
              testID={`${testID}-gorsel-sahne`}
              accessibilityLabel={t("kabuk.gorsel.panel", { ad: sayfa.ad })}
            />
          </View>
        )}
        {adet > 1 ? null : buyut}
      </View>

      {adet > 1 ? (
        <View
          style={styles.kontrol}
          onLayout={(e) => setKontrolY(Math.round(e.nativeEvent.layout.height))}
          testID={`${testID}-kontrol`}
        >
          {/* Sayfa seçimi solda ("Girdi | Sonuç"), büyüt sağda. Dokunma tabanı ve `selected` durumu `Chip`ten. */}
          <ChipRow style={styles.cipler}>
            {sayfalar.map((s, i) => (
              <Chip
                key={s.k}
                label={s.ad}
                active={i === guvenliIndeks}
                onPress={() => {
                  setIndeks(i);
                  setZoom(1);
                }}
                style={styles.cip}
                activeStyle={styles.cipAktif}
                textStyle={styles.cipMetin}
                activeTextStyle={styles.cipMetinAktif}
                testID={`${testID}-cip-${s.k}`}
              />
            ))}
          </ChipRow>

          <View style={styles.okSatiri} testID={`${testID}-gezinme`}>
            {/* İki sayfada oklar çiplerin yinelemesidir; çok sayfada (petri: 7 panel) kaçıncıda olunduğunu sayaç söyler. */}
            {adet > 2 ? (
              <>
                <IconButton
                  label={t("kabuk.gorsel.oncekiPanel")}
                  onPress={() => git(-1)}
                  disabled={guvenliIndeks === 0}
                  testID={`${testID}-onceki`}
                >
                  <ChevronLeft color={guvenliIndeks === 0 ? colors.textTertiary : colors.text} size={control.icon} />
                </IconButton>
                <Text style={styles.sayac} testID={`${testID}-sayac`}>
                  {sayfa.ad} · {guvenliIndeks + 1}/{adet}
                </Text>
                <IconButton
                  label={t("kabuk.gorsel.sonrakiPanel")}
                  onPress={() => git(1)}
                  disabled={guvenliIndeks === adet - 1}
                  testID={`${testID}-sonraki`}
                >
                  <ChevronRight color={guvenliIndeks === adet - 1 ? colors.textTertiary : colors.text} size={control.icon} />
                </IconButton>
              </>
            ) : null}
            {eylem}
            {buyut}
          </View>
        </View>
      ) : null}

      <Modal visible={turn.visible} onDismiss={turn.onDismiss} transparent={false} animationType="fade" onRequestClose={tamEkraniKapat}>
        <TapGuardLayer closing={closing}>
          <View style={[styles.tamKap, { paddingBottom: durdurmaYeri }]} testID={`${testID}-tam-ekran-kap`}>
            <View style={styles.tamBaslik}>
              <Text style={styles.tamAd}>
                {sayfa.ad} · {guvenliIndeks + 1}/{adet}
              </Text>
              <View style={styles.tamAraclar}>
                <IconButton
                  label={t("kabuk.gorsel.uzaklastir")}
                  onPress={() => zoomla(oncekiBasamak(basamaklar, zoomRef.current))}
                  disabled={oncekiBasamak(basamaklar, zoom) >= zoom}
                  testID={`${testID}-uzaklastir`}
                >
                  <Minus color={colors.text} size={control.icon} />
                </IconButton>
                <Text style={styles.zoomEtiket} testID={`${testID}-zoom-etiket`}>
                  {yuzde === null ? t("kabuk.gorsel.sigdir") : t("ai.ortak.yuzde", { deger: yuzde })}
                </Text>
                <IconButton
                  label={t("kabuk.gorsel.yakinlastir")}
                  onPress={() => zoomla(sonrakiBasamak(basamaklar, zoomRef.current))}
                  disabled={sonrakiBasamak(basamaklar, zoom) <= zoom}
                  testID={`${testID}-yakinlastir`}
                >
                  <Plus color={colors.text} size={control.icon} />
                </IconButton>
                {/* ⚠️ Kapanışta SAYFA İNDEKSİ KORUNUR — sıfırlamak, operatörün 7 panel içinde
                    bulduğu yeri her tam ekran kapanışında kaybetmesi demekti. */}
                <IconButton label={t("ortak.kapat")} onPress={() => setTamEkran(false)} testID={`${testID}-tam-ekran-kapat`}>
                  <X color={colors.text} size={control.icon} />
                </IconButton>
              </View>
            </View>

            {/* ⚠️ İÇ İÇE `ScrollView` TERK EDİLDİ. Önce yatay kaydırıcının yüksekliği sıfıra
                çöküyordu (görsel hiç çizilmedi); açık yükseklik verince çizildi ama ZOOM İŞE
                YARAMIYORDU: taban ölçü SATIR İÇİ kutuydu, yani tam ekran zaten "sığdırılmış"
                değildi ve %200 gözle fark edilmiyordu. Ayrıca kaydırıcıların ortalanmış içerik
                kabı, içerik taşınca üst kenarı ERİŞİLEMEZ yapıyordu.
                ⚠️ YERİNE: kırpan tek bir kap + `transform` ile ölçekleme/kaydırma. Taban ölçü
                TAM EKRAN GÖRÜNÜMÜNDEN hesaplanır (zoom %100 = ekrana SIĞDIR), tekerlek sürekli
                yakınlaştırır, sürükleme kaydırır. Sahibin istediği "fotoğraf görüntüleyici" davranışı. */}
            <View
              ref={tamAlanRef}
              style={styles.tamAlan}
              testID={`${testID}-tam-alan`}
              onLayout={(e) => {
                const { width, height } = e.nativeEvent.layout;
                setGorunum((g) => (Math.abs(g.w - width) >= 1 || Math.abs(g.h - height) >= 1 ? { w: width, h: height } : g));
              }}
              {...tasiyici.panHandlers}
            >
              {tamOlcu ? (
                <View style={tamOlcu} testID={`${testID}-tam-kutu`}>
                  <Image
                    source={{ uri: sayfa.uri }}
                    style={{ width: tamOlcu.width, height: tamOlcu.height, transform: kayma }}
                    resizeMode="contain"
                    testID={`${testID}-gorsel-tam`}
                    accessibilityLabel={t("kabuk.gorsel.panel", { ad: sayfa.ad })}
                  />
                  <View style={[StyleSheet.absoluteFill, { transform: kayma }]} pointerEvents="none" testID={`${testID}-tam-katman`}>
                    {ustKatman?.(tamOlcu, sayfa, kaynakBoyu)}
                  </View>
                </View>
              ) : (
                // Ölçüm gelmemişse yine de göster (satır içi yedek çizimin tam ekran ikizi).
                <Image
                  source={{ uri: sayfa.uri }}
                  style={styles.olcumsuzGorsel}
                  resizeMode="contain"
                  testID={`${testID}-gorsel-tam`}
                  accessibilityLabel={t("kabuk.gorsel.panel", { ad: sayfa.ad })}
                />
              )}
            </View>
            <Text style={styles.tamIpucu}>{dokunmatikMi() ? t("kabuk.gorsel.dokunmaIpucu") : t("kabuk.gorsel.tekerlekIpucu")}</Text>
          </View>
        </TapGuardLayer>
        <ModalToast />
        <ModalEmergencyStop onHeight={setDurdurmaYeri} />
      </Modal>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    dis: { width: "100%" },
    // Görüntü siyah zeminin ortasında durur; oranı kutuya uymayan fotoğrafın yanları boş zemindir.
    kap: { width: "100%", alignItems: "center", backgroundColor: colors.media, borderRadius: radius.control, overflow: "hidden" },
    // Ölçüm gelmeden çizilen yedek kutu: oran kilidi YOK, yalnız yükseklik sınırlı.
    olcumsuz: { width: "100%" },
    olcumsuzGorsel: { width: "100%", height: "100%" },
    kutu: { alignSelf: "center", backgroundColor: colors.media, borderWidth: CERCEVE, borderColor: colors.media, overflow: "hidden" },
    // Tek sayfada seçilecek bir şey yok: büyüt düğmesi görüntünün köşesindedir (ayrı satır açılmaz).
    kosede: { position: "absolute", top: d.space.sm, right: d.space.sm, borderRadius: radius.control, backgroundColor: colors.scrim },
    kontrol: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, marginTop: d.space.md },
    okSatiri: { flexDirection: "row", alignItems: "center", flexShrink: 1, maxWidth: "100%", gap: d.space.xs, marginLeft: "auto" },
    sayac: { flexShrink: 1, minWidth: 0, textAlign: "center", color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    cipler: {
      flexShrink: 1,
      gap: d.space.xs,
      padding: d.space.xs,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
    },
    cip: { borderRadius: radius.control, paddingVertical: d.space.xs, paddingHorizontal: d.space.lg },
    cipAktif: { backgroundColor: colors.surfaceSelected },
    cipMetin: { color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500" },
    cipMetinAktif: { color: colors.text, fontWeight: "600" },
    tamKap: { flex: 1, backgroundColor: colors.media },
    tamBaslik: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: d.space.sm,
      paddingHorizontal: d.layout.pad,
      paddingVertical: d.space.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
      backgroundColor: colors.surface,
    },
    tamAd: { ...fillWrapRow(), color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    tamAraclar: { flexDirection: "row", alignItems: "center", gap: d.space.xs },
    zoomEtiket: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "600", minWidth: 44, textAlign: "center" },
    // Kırpan kap: görsel transform ile büyür / kayar, taşan kısım gizlenir.
    tamAlan: { flex: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
    tamIpucu: { color: colors.textTertiary, fontSize: d.type.small, textAlign: "center", padding: d.space.sm },
  });

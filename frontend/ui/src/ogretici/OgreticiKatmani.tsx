// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1 · INC-A-62) — ÖĞRETİCİ KATMANI. Uygulamayı SARAR: mor TANITIM şeridi + balon (metin · "Şuraya dokunun" · [Benim yerime
 * yap] · [‹ Geri] [Atla] [İleri / Anladım / Bitir]) + DIL-3 dil sorusu + dışarıdan kapanış iletisi. Klavye: Enter = sonraki, Esc = çık (web);
 * Android geri = ‹ Geri. Balon ekran okuyucuya okunur (canlı bölge); düğmeler ≥ 44 px.
 *
 * YERLEŞİM — ACİL DURDUR hiçbir kipte örtülmez:
 *  - Şerit ve kapanış iletisi uygulamanın ÜSTÜNDE yer açar (içeriği aşağı iter, üstüne binmez).
 *  - Web (`olcucu.olcer`): şerit, karartma ve balon `UstKatman` portalında — açık pencerelerin (RN Modal) üstünde, kayan ACİL DURDUR'un
 *    altında. Karartmada vurgulanan GERÇEK öğe ve her ACİL DURDUR DELİK; balonun yeri ölçülür (`balonYerlestir`), uygun yer yoksa çizilmez.
 *  - Native: karartma yok, balon akışta (uygulamayı iter); dokunuş dinlenemez → [İleri] görünür. Öğe halkayla gösterilir (`useNativeTarget`),
 *    gösterilemiyorsa balon adını söyler (DA-41).
 * Tanıtım açılıp kapanınca sarılan uygulama YENİDEN KURULMAZ (aynı yerde, aynı anahtarla çizilir).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackHandler, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type LayoutChangeEvent, type ViewStyle } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { useDilSecimi } from "@/components/domain/DilSecimKarti";
import { GES_WEB_KATMAN } from "@/components/ui/GlobalEmergencyStop";
import { UstKatman } from "@/components/ui/UstKatman";
import type { Dil } from "@/i18n/dil";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { balonYerlestir, gorunurMu, karartmaParcalari, type Boyut, type Dikdortgen, type HedefYonu, type Olcum } from "@/ogretici/karartma";
import { BENIM_YERIME_ESIGI, type Adim } from "@/ogretici/motor";
import { useOgretici, type OgreticiDegeri } from "@/ogretici/OgreticiContext";
import { olcucusuz, pencereAcikMi, webOlcucu, type AcikPencere, type HedefOlcucu } from "@/ogretici/olcucu";
import { OrnekUyari } from "@/ogretici/OrnekUyari";
import { tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";
import { TopBandHeightContext } from "@/ogretici/topBandHeight";
import { useNativeTarget } from "@/ogretici/useNativeTarget";

/** Açık pencerelerin (RN-web Modal: 9999) üstünde, kayan ACİL DURDUR'un altında. */
export const OGRETICI_WEB_KATMANI = GES_WEB_KATMAN - 1000;
const webKatman = { position: "fixed", zIndex: OGRETICI_WEB_KATMANI } as unknown as ViewStyle;

const OLCUM_ARALIGI_MS = 400;
/** Hedef bu kadar ölçüm boyunca ekranda yoksa (≈ 1 sn) adım [İleri] ile de geçilir — kullanıcı takılmaz. */
const HEDEF_YOK_ESIGI = 3;
const BALON_AZAMI = 520;
const BALON_ILK_YUKSEKLIK = 180;
const SERIT_ILK_YUKSEKLIK = touch.min + 2 * spacing.xs;

/** DIL-3 dil sorusu — seçim Ayarlar'daki AYNI yoldan (`useDilSecimi().sec`: `pemf.dil` + masaüstünde sunucuya), tanıtım geçidi henüz KAPALI. */
/** `bekle`: "form kapanacak" sorusu ekrandayken dil düğmeleri basılmaz (DA-36) — web'de balon o pencerenin üstünde kalır; ikinci dil dokunuşu
 *  soruyu bir dilde, tanıtımı öteki dilde bırakıyordu. */
function DilSorusu({ onSecildi, onCik, bekle }: { onSecildi: () => void; onCik: () => void; bekle: boolean }) {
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
        <TouchableOpacity style={[styles.birincil, bekle && styles.pasif]} disabled={bekle} onPress={() => void sec_("tr")} accessibilityRole="button" testID="ogretici-dil-tr">
          <Text style={styles.birincilYazi}>{t("ogretici.dil.tr")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.birincil, bekle && styles.pasif]} disabled={bekle} onPress={() => void sec_("en")} accessibilityRole="button" testID="ogretici-dil-en">
          <Text style={styles.birincilYazi}>{t("ogretici.dil.en")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function surayaDokunun(t: TFunction, yon: HedefYonu): string {
  switch (yon) {
    case "asagi":
      return t("ogretici.surayaDokununAsagi");
    case "sol":
      return t("ogretici.surayaDokununSol");
    case "sag":
      return t("ogretici.surayaDokununSag");
    default:
      return t("ogretici.surayaDokunun");
  }
}

const ornekYaz = (adim: Adim, olcucu: HedefOlcucu) => {
  if (adim.hedef && adim.yaz) olcucu.yaz(adim.hedef, adim.yaz());
};

/** Balonun içi: dil sorusu ya da etkin adım. `ileriAcik`: dokunuş adımı [İleri] ile de geçilir (dokunuş dinlenemiyor / hedef ekranda yok ya da
 *  soluk). `tekSatir` (DA-38): alçak ekranda balona yer yoksa metin ve düğmeler yan yana — ince şerit. `targetOff` (DA-43): öğe soluk —
 *  "Şuraya dokunun" yerine [İleri]'yi söyler. */
function Balon({ o, olcucu, ileriAcik, yon = "yukari", tekSatir = false, hint = null, targetOff = false }:
  { o: OgreticiDegeri; olcucu: HedefOlcucu; ileriAcik: boolean; yon?: HedefYonu; tekSatir?: boolean; hint?: string | null; targetOff?: boolean }) {
  const { t } = useTranslation();
  const tanitim = useTanitimDurumu();
  if (o.durum.dilSorusu) return <DilSorusu onSecildi={o.dilSecildi} onCik={o.cik} bekle={o.formSoruluyor} />;
  const adim = o.adim;
  if (!adim) return null;
  const toplam = o.durum.bolum!.adimlar.length;
  const dokunus = adim.beklenen === "hedef";
  const zatenTamam = adim.tamam?.(tanitim) === true;
  const gec = () => {
    if (!dokunus) {
      ornekYaz(adim, olcucu);
      return o.ileri();
    }
    if (!zatenTamam) adim.yap?.(o.araclar);
    o.hedefDokundu(adim.hedef);
  };
  const ileriGoster = !dokunus || ileriAcik || zatenTamam;
  return (
    <View style={[styles.balon, tekSatir && styles.balonSerit]} testID="ogretici-balon" accessibilityLiveRegion="polite">
      {tekSatir ? null : <Text style={styles.sayac}>{t("ogretici.adimSayaci", { n: o.durum.adim + 1, toplam })}</Text>}
      <Text style={[styles.metin, tekSatir && styles.metinSerit]} testID="ogretici-balon-metni">{adim.metin()}</Text>
      {hint ? <Text style={styles.sayac} testID="ogretici-hedef-adi">{t("ogretici.hedefAdi", { ad: hint })}</Text> : null}
      {adim.ornek ? <OrnekUyari tur={adim.ornek} /> : null}
      {targetOff && dokunus ? (
        <Text style={styles.uyari} testID="ogretici-hedef-kapali">{t("ogretici.hedefKapali")}</Text>
      ) : o.durum.yanlis > 0 ? (
        <Text style={styles.uyari} testID="ogretici-suraya">{surayaDokunun(t, yon)}</Text>
      ) : null}
      <View style={styles.satir}>
        {o.durum.adim > 0 ? (
          <TouchableOpacity style={styles.ikincil} onPress={o.geri} accessibilityRole="button" testID="ogretici-geri">
            <Text style={styles.ikincilYazi}>{t("ogretici.geri")}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.ikincil} onPress={o.atla} accessibilityRole="button" testID="ogretici-atla">
          <Text style={styles.ikincilYazi}>{t("ogretici.atla")}</Text>
        </TouchableOpacity>
        {ileriGoster ? (
          <TouchableOpacity style={styles.birincil} onPress={gec} accessibilityRole="button" testID="ogretici-ileri">
            <Text style={styles.birincilYazi}>
              {o.durum.adim >= toplam - 1 ? t("ogretici.bitir") : adim.beklenen === "anladim" ? t("ogretici.anladim") : t("ogretici.ileri")}
            </Text>
          </TouchableOpacity>
        ) : o.durum.yanlis >= BENIM_YERIME_ESIGI ? (
          <TouchableOpacity style={styles.birincil} accessibilityRole="button" testID="ogretici-benim-yerime"
            onPress={() => {
              // Web: öğe kendi işini yapar, dokunuş dinleyicisi / `tamam` ilerletir. Adımın kendi işi (`yap`) varsa o kullanılır.
              if (!adim.yap && adim.hedef && olcucu.bas(adim.hedef)) return;
              gec();
            }}>
            <Text style={styles.birincilYazi}>{t("ogretici.benimYerimeYap")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

/** Mor şerit: geçit açıkken HER ZAMAN çizilir (INC-A-61). `onLayout` → web'de altında o kadar yer açılır. */
function Serit({ pay, onCik, onYukseklik }: { pay: EdgeInsets; onCik: () => void; onYukseklik?: (h: number) => void }) {
  const { t } = useTranslation();
  return (
    <View style={[styles.serit, { paddingTop: pay.top + spacing.xs, paddingLeft: spacing.md + pay.left, paddingRight: spacing.md + pay.right }]} testID="ogretici-tanitim-seridi"
      onLayout={(e: LayoutChangeEvent) => onYukseklik?.(e.nativeEvent.layout.height)}>
      <Text style={styles.seritYazi}>{t("ogretici.serit")}</Text>
      <TouchableOpacity style={styles.seritDugme} onPress={onCik} accessibilityRole="button" testID="ogretici-cik">
        <Text style={styles.seritDugmeYazi}>{t("ogretici.cik")}</Text>
      </TouchableOpacity>
    </View>
  );
}

interface EkranOlcumu {
  adim: string | null;
  ekran: Dikdortgen;
  hedef: Olcum;
  /** Balonun söz ettiği öteki öğeler (`Adim.goster`). */
  goster: Olcum[];
  acil: Olcum[];
  pencere: AcikPencere | null;
  /** Hedef art arda kaç ölçümdür ekranda yok ya da soluk (DA-43: model paketi kurulu değil) — bir anlık soluklukta [İleri] yanıp sönmesin. */
  yok: number;
  /** Hedef ekranda ama soluk. */
  off: boolean;
}

/** Web: karartma + vurgu + balon (yeri ölçülür). Ölçüm adım değişince ve kısa aralıkla (kaydırma / yerleşim / pencere değişir). */
function OlculuKatman({ o, olcucu, ustSinir }: { o: OgreticiDegeri; olcucu: HedefOlcucu; ustSinir: number }) {
  const { width } = useWindowDimensions();
  const [olcum, setOlcum] = useState<EkranOlcumu | null>(null);
  const [yukseklik, setYukseklik] = useState(BALON_ILK_YUKSEKLIK);
  const [seritYuksekligi, setSeritYuksekligi] = useState(SERIT_ILK_YUKSEKLIK);
  const adim = o.adim;
  // Ekranda OLMAYAN balonun ölçüsü eski adımındır: yeni adımda ilk tahmine döner (uzun metin sığmadıysa sonraki kısa adım yine denenir).
  // Ekrandakinin ölçüsüne dokunulmaz — boyu değişmezse `onLayout` yeniden gelmez.
  const cizilenRef = useRef<"balon" | "serit" | null>(null);
  useEffect(() => {
    if (cizilenRef.current !== "balon") setYukseklik(BALON_ILK_YUKSEKLIK);
    if (cizilenRef.current !== "serit") setSeritYuksekligi(SERIT_ILK_YUKSEKLIK);
  }, [adim]);
  const kaydirilanRef = useRef<Adim | null>(null);
  useEffect(() => {
    const id = adim?.hedef ?? null;
    const olc = () => {
      const tam = olcucu.ekran();
      const ekran = { ...tam, y: tam.y + ustSinir, h: Math.max(0, tam.h - ustSinir) };
      const hedef = id ? olcucu.olc(id) : undefined;
      const pencere = olcucu.pencere(id);
      if (id && hedef && kaydirilanRef.current !== adim) {
        kaydirilanRef.current = adim; // adım başına BİR kez: kullanıcının kaydırmasıyla çekişmez
        if (!gorunurMu(ekran, hedef) || olcucu.ortulu(id)) olcucu.kaydir(id);
      }
      setOlcum((onceki) => {
        const off = !!id && !!hedef && olcucu.kapali(id);
        const yok = id && (!hedef || off) ? Math.min(HEDEF_YOK_ESIGI, (onceki?.adim === adim?.id ? onceki!.yok : 0) + 1) : 0;
        const yeni: EkranOlcumu = { adim: adim?.id ?? null, ekran, hedef, goster: (adim?.goster ?? []).map((h) => olcucu.olc(h)), acil: olcucu.acilDurdurlar(), pencere, yok, off };
        return JSON.stringify(yeni) === JSON.stringify(onceki) ? onceki : yeni;
      });
    };
    olc();
    const zamanlayici = setInterval(olc, OLCUM_ARALIGI_MS);
    return () => clearInterval(zamanlayici);
  }, [adim, olcucu, ustSinir]);

  if (!olcum) return null;
  // Açık pencere hedefi içermiyorsa (ör. Başlat'tan önceki onay) karartma ve vurgu YOK: kullanıcı önce pencereyi yanıtlar.
  const hedef = olcum.pencere && !olcum.pencere.hedefIcinde ? null : olcum.hedef;
  const parcalar = karartmaParcalari(olcum.ekran, hedef, olcum.acil, olcum.goster);
  const tamGenislik = olcum.ekran.w - 2 * spacing.md;
  const yerBul = (b: Boyut) => balonYerlestir(olcum.ekran, hedef, olcum.acil, olcum.pencere?.dugmeler ?? [], b, width < 600);
  const balonYeri = yerBul({ w: Math.min(BALON_AZAMI, tamGenislik), h: yukseklik });
  // DA-38 (K-G82-5): yan tutulan telefonda ACİL DURDUR kartı açıkken balon sığmaz → aynı adım tam genişlikte ince şerit olarak.
  const tekSatir = !balonYeri && !!adim;
  const yer = tekSatir ? yerBul({ w: tamGenislik, h: seritYuksekligi }) : balonYeri;
  const skippable = olcum.yok >= HEDEF_YOK_ESIGI;
  cizilenRef.current = !yer ? null : tekSatir ? "serit" : "balon";
  return (
    <>
      {(parcalar ?? []).map((p, i) => (
        // Dokunuşu YAKALAYAN karartma (düğme değil — boyutu deliğe göre; dokunma hedefi tabanı UYGULANMAZ, uygulanırsa ACİL DURDUR deliği daralır).
        <View key={i} testID="ogretici-karartma" accessible={false} onStartShouldSetResponder={() => true} onResponderRelease={o.yanlis}
          style={[styles.karartma, { left: p.x, top: p.y, width: p.w, height: p.h }]} />
      ))}
      {hedef && parcalar ? (
        <View pointerEvents="none" testID="ogretici-vurgu"
          style={[styles.vurgu, { left: hedef.x - 4, top: hedef.y - 4, width: hedef.w + 8, height: hedef.h + 8 }]} />
      ) : null}
      {yer ? (
        <View key={tekSatir ? "serit" : "balon"} testID={tekSatir ? "ogretici-serit-yeri" : "ogretici-balon-yeri"}
          style={{ position: "absolute", left: yer.x, top: yer.y, width: tekSatir ? tamGenislik : Math.min(BALON_AZAMI, tamGenislik) }}
          onLayout={(e: LayoutChangeEvent) => (tekSatir ? setSeritYuksekligi : setYukseklik)(e.nativeEvent.layout.height)}>
          <Balon o={o} olcucu={olcucu} ileriAcik={skippable} yon={yer.yon} tekSatir={tekSatir} targetOff={skippable && olcum.off} />
        </View>
      ) : null}
    </>
  );
}

/** Odak bir düğmede / kutudaysa Enter onundur (balon düğmesi zaten kendi işini yapar → adım iki kez atlanmaz). */
function odakMesgul(): boolean {
  const el = document.activeElement;
  return !!el && el !== document.body && (el.getAttribute("role") === "button" || /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/** Adımın kendiliğinden ilerlemesi (dokunuş / `tamam`), klavye ve Android geri tuşu. */
function useAdimOlaylari(o: OgreticiDegeri | null, olcucu: HedefOlcucu, acik: boolean) {
  const tanitim = useTanitimDurumu();
  const adim = o?.adim ?? null;
  const hedefDokundu = o?.hedefDokundu;
  // Hedef dokunuşu → sonraki adım. `tamam` tanımlıysa dokunuş yetmez (onay penceresi / hata olabilir): örnek kartın durumu ilerletir.
  useEffect(() => {
    if (!adim?.hedef || adim.beklenen !== "hedef" || adim.tamam || !hedefDokundu) return undefined;
    return olcucu.dokunusDinle(adim.hedef, () => hedefDokundu(adim.hedef));
  }, [adim, hedefDokundu, olcucu]);
  const oncekiRef = useRef<{ adim: Adim | null; tamam: boolean }>({ adim: null, tamam: false });
  useEffect(() => {
    const tamam = adim?.tamam?.(tanitim) === true;
    const ayniAdim = oncekiRef.current.adim === adim;
    const olustu = ayniAdim && tamam && !oncekiRef.current.tamam; // adıma girerken zaten tamamsa ([‹ Geri]) kendiliğinden atlanmaz
    oncekiRef.current = { adim, tamam };
    if (olustu) hedefDokundu?.(adim!.hedef);
  }, [adim, tanitim, hedefDokundu]);

  const ileri = o?.ileri;
  const cik = o?.cik;
  useEffect(() => {
    if (!acik || Platform.OS !== "web" || !ileri || !cik) return undefined;
    const tus = (e: KeyboardEvent) => {
      // RN-web Modal Esc'i `keyup`'ta dinler: pencere açıkken Esc yalnız PENCEREYİ kapatır.
      if (e.key === "Escape" && !pencereAcikMi()) cik();
      else if (e.key === "Enter" && adim && adim.beklenen !== "hedef" && !odakMesgul()) {
        ornekYaz(adim, olcucu);
        ileri();
      }
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, [acik, adim, ileri, cik, olcucu]);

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
}

export function OgreticiKatmani({ olcucu = Platform.OS === "web" ? webOlcucu : olcucusuz, children }: { olcucu?: HedefOlcucu; children?: ReactNode }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [seritYuksekligi, setSeritYuksekligi] = useState(SERIT_ILK_YUKSEKLIK);
  const [bantYuksekligi, setBantYuksekligi] = useState(0);
  // INC-A-61 (1): şerit çizili ⟺ tanıtım geçidi AÇIK (depodan okunur, motordan değil). Katman söküldüğü an geçit kapanır.
  const serit = useTanitimDurumu().acik;
  const acik = !!o?.durum.bolum || serit;
  const saglayici = !!o;
  useEffect(() => (saglayici ? tanitimDeposu.seridiBagla() : undefined), [saglayici]);
  useAdimOlaylari(o, olcucu, acik);

  const kapanis = !acik ? o?.kapanis ?? null : null;
  const balonAkista = acik && !olcucu.olcer;
  const native = useNativeTarget(o?.adim ?? null, balonAkista); // DA-41
  // Üst güvenli alan payını en üstteki öğe alır; altındaki uygulamaya 0 verilir (iki kez pay bırakılmaz).
  const ustDolu = serit || balonAkista || kapanis !== null;
  const icInsets = useMemo(() => (ustDolu ? { ...insets, top: 0 } : insets), [ustDolu, insets]);
  // Yan çevrilmiş telefonda sistem çubuğu / kamera kesiği (INC-A-69 (6)).
  const yanPay = { marginLeft: insets.left, marginRight: insets.right };
  if (!o) return <>{children}</>;

  return (
    <View style={styles.kok}>
      {ustDolu ? (
        <View key="ust" testID="ogretici-ust-bant" onLayout={(e: LayoutChangeEvent) => setBantYuksekligi(e.nativeEvent.layout.height)}>
          {serit && olcucu.olcer ? <View style={{ height: seritYuksekligi }} /> : null}
          {serit && !olcucu.olcer ? <Serit pay={insets} onCik={o.cik} /> : null}
          {balonAkista ? (
            <ScrollView style={{ flexGrow: 0, maxHeight: height / 2, marginTop: serit ? 0 : insets.top, ...yanPay }} testID="ogretici-akis-balonu">
              <Balon o={o} olcucu={olcucu} ileriAcik hint={native.hint} />
            </ScrollView>
          ) : null}
          {kapanis ? (
            <View style={[styles.balon, { marginTop: insets.top, ...yanPay }]} accessibilityLiveRegion="assertive" testID="ogretici-kapanis-iletisi">
              <Text style={styles.metin}>
                {kapanis === "acilDurdur" ? t("ogretici.kapanis.acilDurdur")
                  : kapanis === "gercekKart" ? t("ogretici.kapanis.gercekKart") : t("ogretici.kapanis.durdurmaTeyitsiz")}
              </Text>
              <View style={styles.satir}>
                <TouchableOpacity style={styles.birincil} onPress={o.kapanisiOkundu} accessibilityRole="button" testID="ogretici-kapanis-tamam">
                  <Text style={styles.birincilYazi}>{t("ogretici.kapanis.tamam")}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      <SafeAreaInsetsContext.Provider key="uygulama" value={icInsets}>
        <TopBandHeightContext.Provider value={ustDolu ? bantYuksekligi : 0}>
          <View style={styles.kok}>{children}</View>
        </TopBandHeightContext.Provider>
      </SafeAreaInsetsContext.Provider>
      {balonAkista ? (
        <View key="halka" ref={native.layerRef} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} testID="ogretici-halka-katmani">
          {native.rect ? (
            <View testID="ogretici-halka" style={[styles.vurgu, { left: native.rect.x, top: native.rect.y, width: native.rect.w, height: native.rect.h }]} />
          ) : null}
        </View>
      ) : null}
      {acik && olcucu.olcer ? (
        <UstKatman key="katman">
          <View style={[StyleSheet.absoluteFill, Platform.OS === "web" && webKatman]} pointerEvents="box-none" testID="ogretici-katmani">
            <OlculuKatman o={o} olcucu={olcucu} ustSinir={serit ? seritYuksekligi : insets.top} />
            {serit ? (
              <View style={styles.seritYeri} pointerEvents="box-none">
                <Serit pay={insets} onCik={o.cik} onYukseklik={setSeritYuksekligi} />
              </View>
            ) : null}
          </View>
        </UstKatman>
      ) : null}
    </View>
  );
}

const MOR = "#6d28d9";
const styles = StyleSheet.create({
  pasif: { opacity: 0.5 },
  kok: { flex: 1 },
  karartma: { position: "absolute", backgroundColor: "rgba(2, 6, 23, 0.72)" },
  vurgu: { position: "absolute", borderWidth: 3, borderColor: "#facc15", borderRadius: radius.md },
  seritYeri: { position: "absolute", top: 0, left: 0, right: 0 },
  serit: {
    flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm, paddingBottom: spacing.xs, backgroundColor: MOR,
  },
  seritYazi: { flex: 1, minWidth: 160, color: colors.white, fontSize: typography.body, fontWeight: "800" },
  seritDugme: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.white },
  seritDugmeYazi: { color: colors.white, fontSize: typography.body, fontWeight: "700" },
  balon: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.panel, borderWidth: 2, borderColor: MOR },
  balonSerit: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingVertical: spacing.xs },
  sayac: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  metin: { color: colors.text, fontSize: typography.body, lineHeight: 22 },
  metinSerit: { flex: 1, minWidth: 240 },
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

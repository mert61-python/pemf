// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1 · INC-A-62) — ÖĞRETİCİ KATMANI (tasarım s. 76–77, 124–125). Uygulamayı SARAR: açık renk TANITIM şeridi + balon (sayaç ·
 * metin · "Şuraya dokunun" · [Atla] … [‹ Geri] [İleri / Anladım / Bitir / Benim yerime yap]) + DIL-3 dil sorusu + dışarıdan kapanış iletisi.
 * Klavye: Enter = sonraki, Esc = çık (web); Android geri = ‹ Geri. Balon ekran okuyucuya okunur (canlı bölge); düğmeler ≥ 44 px.
 *
 * YERLEŞİM — ACİL DURDUR hiçbir kipte örtülmez:
 *  - Şerit ve kapanış iletisi uygulamanın ÜSTÜNDE yer açar (içeriği aşağı iter, üstüne binmez).
 *  - Web (`olcucu.olcer`): şerit, dokunuş örtüsü ve balon `TopLayer` portalında — açık pencerelerin (RN Modal) üstünde, kayan ACİL DURDUR'un
 *    altında. Örtü SAYDAMDIR (anlatılan ekran okunur kalır); vurgulanan GERÇEK öğe ve her ACİL DURDUR DELİK. Yalnız dil sorusu arkasını
 *    karartır, dokunuşu tutmaz. Balonun yeri ölçülür (`balonYerlestir`), uygun yer yoksa çizilmez.
 *  - Native: karartma yok, balon akışta (uygulamayı iter); dokunuş dinlenemez → [İleri] görünür. Öğe halkayla gösterilir (`useNativeTarget`),
 *    gösterilemiyorsa balon adını söyler (DA-41).
 * Tanıtım açılıp kapanınca sarılan uygulama YENİDEN KURULMAZ (aynı yerde, aynı anahtarla çizilir).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent, type ViewStyle } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, GraduationCap, Languages } from "lucide-react-native";

import { useDilSecimi } from "@/components/domain/LangCard";
import { Button } from "@/components/ui/Button";
import { GES_WEB_KATMAN } from "@/components/ui/GlobalEmergencyStop";
import { TopLayer } from "@/components/ui/TopLayer";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { closeAfterTapGuard, useMarkOnClose, useTapGuard } from "@/hooks/useTapGuard";
import type { Dil } from "@/i18n/lang";
import { type Design, LARGE_SCALE } from "@/theme/design";
import { colors, elevation, radius } from "@/theme/tokens";
import { balonYerlestir, gorunurMu, halkaKutusu, karartmaParcalari, type Boyut, type Dikdortgen, type HedefYonu, type Olcum } from "@/tutorial/dimming";
import { BENIM_YERIME_ESIGI, type Adim } from "@/tutorial/engine";
import { useOgretici, type OgreticiDegeri } from "@/tutorial/TutorialContext";
import { olcucusuz, pencereAcikMi, webOlcucu, type AcikPencere, type HedefOlcucu } from "@/tutorial/gauge";
import { ExampleAlert } from "@/tutorial/ExampleAlert";
import { tanitimDeposu, useTanitimDurumu } from "@/tutorial/tourCard";
import { TopBandHeightContext } from "@/tutorial/topBandHeight";
import { useNativeTarget } from "@/tutorial/useNativeTarget";

/** Açık pencerelerin (RN-web Modal: 9999) üstünde, kayan ACİL DURDUR'un altında. */
export const OGRETICI_WEB_KATMANI = GES_WEB_KATMAN - 1000;
const webKatman = { position: "fixed", zIndex: OGRETICI_WEB_KATMANI } as unknown as ViewStyle;

const OLCUM_ARALIGI_MS = 400;
/** Adım başlarken kapanmakta olan pencere (ör. «Tanıtımlar») bu kadar beklenir: balon önce anlattığı öğenin üstünde belirip sonra yerine zıplıyordu. */
const PENCERE_PAYI_MS = 1000;
/** Hedef bu kadar ölçüm boyunca ekranda yoksa (≈ 1 sn) adım [İleri] ile de geçilir — kullanıcı takılmaz. */
const HEDEF_YOK_ESIGI = 3;
const BALON_AZAMI = 400;
const BALON_ILK_YUKSEKLIK = 180;
/** Vurgu çizgisi öğenin bu kadar dışından geçer: 4 px boşluk + 3 px çizgi. */
const RING_OUTSET = 7;
const seritIlkYukseklik = (d: Design) => d.control.min + 2 * d.space.xs;

/** DIL-3 dil sorusu — seçim Ayarlar'daki AYNI yoldan (`useDilSecimi().sec`: `pemf.dil` + masaüstünde sunucuya), tanıtım geçidi henüz KAPALI. */
/** `bekle`: "form kapanacak" sorusu ekrandayken dil düğmeleri basılmaz (DA-36) — web'de balon o pencerenin üstünde kalır; ikinci dil dokunuşu
 *  soruyu bir dilde, tanıtımı öteki dilde bırakıyordu. */
function DilSorusu({ onSecildi, onCik, bekle }: { onSecildi: () => void; onCik: () => void; bekle: boolean }) {
  const { t } = useTranslation();
  const { etkin, sec } = useDilSecimi();
  const s = useDesignStyles(createStyles);
  const stacked = useResponsive().shellKind === "bottom";
  const sec_ = async (dil: Dil) => {
    await sec(dil);
    onSecildi();
  };
  const languages: Dil[] = etkin === "en" ? ["tr", "en"] : ["en", "tr"];
  const leave = <Button variant="ghost" size="lg" label={t("ogretici.cik")} onPress={onCik} testID="ogretici-dil-cik" />;
  return (
    <View style={[s.card, s.question]} testID="ogretici-dil-sorusu" accessibilityLiveRegion="polite">
      <View style={s.questionHead}>
        <Languages color={colors.accent} size={s.questionIcon.width} />
        <Text style={s.questionTitle} accessibilityRole="header">{t("ogretici.dil.soru")}</Text>
      </View>
      <Text style={s.quiet}>{t("ogretici.dil.aciklama")}</Text>
      {/* Dik telefonda alt alta, tam genişlikte: iki dil eşit durur, «Tanıtımdan çık» onlardan ayrı en altta (göz R2-25). */}
      <View style={[s.questionActions, stacked && s.questionStacked]} testID="ogretici-dil-dugmeleri">
        {stacked ? null : leave}
        {/* Kullanılan dil sarı; yan yana dizilişte sonda, alt altayken başta. Öteki çerçeveli. */}
        {(stacked ? [...languages].reverse() : languages).map((dil) => (
          <Button key={dil} size="lg" variant={dil === etkin ? "primary" : "secondary"} icon={dil === etkin ? <Check /> : undefined}
            label={dil === "en" ? t("ogretici.dil.en") : t("ogretici.dil.tr")} disabled={bekle} onPress={() => void sec_(dil)} testID={`ogretici-dil-${dil}`} />
        ))}
        {stacked ? leave : null}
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
  const s = useDesignStyles(createStyles);
  const tanitim = useTanitimDurumu();
  const { held, hold } = useTapGuard();
  const cancelClose = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelClose.current?.(), []);
  /** Turu bitiren basış: balon kısa süre yerinde kalır, çift basışın ikincisi altındaki sayfaya düşmez. */
  const closeWith = (close: () => void) => { hold(); cancelClose.current = closeAfterTapGuard(Date.now(), close); };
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
  const last = o.durum.adim >= toplam - 1;
  return (
    <View style={[s.card, tekSatir && s.cardStrip, held && s.closing]} pointerEvents={held ? "box-only" : "auto"} testID="ogretici-balon" accessibilityLiveRegion="polite">
      {tekSatir ? null : <Text style={s.quiet}>{t("ogretici.adimSayaci", { n: o.durum.adim + 1, toplam })}</Text>}
      <Text style={[s.message, tekSatir && s.messageStrip]} testID="ogretici-balon-metni">{adim.metin()}</Text>
      {hint ? <Text style={s.quiet} testID="ogretici-hedef-adi">{t("ogretici.hedefAdi", { ad: hint })}</Text> : null}
      {adim.ornek ? <ExampleAlert tur={adim.ornek} /> : null}
      {targetOff && dokunus ? (
        <Text style={s.warning} testID="ogretici-hedef-kapali">{t("ogretici.hedefKapali")}</Text>
      ) : o.durum.yanlis > 0 ? (
        <Text style={s.warning} testID="ogretici-suraya">{surayaDokunun(t, yon)}</Text>
      ) : null}
      <View style={s.actions}>
        <Button variant="ghost" size="lg" label={t("ogretici.atla")} onPress={() => closeWith(o.atla)} testID="ogretici-atla" />
        <View style={s.actionsEnd}>
          {o.durum.adim > 0 ? (
            <Button variant="secondary" size="lg" icon={<ChevronLeft />} label={t("ortak.geri")} onPress={o.geri} testID="ogretici-geri" />
          ) : null}
          {ileriGoster ? (
            <Button size="lg" onPress={() => (last ? closeWith(gec) : gec())} testID="ogretici-ileri"
              label={last ? t("ogretici.bitir") : adim.beklenen === "anladim" ? t("ogretici.anladim") : t("ogretici.ileri")} />
          ) : o.durum.yanlis >= BENIM_YERIME_ESIGI ? (
            <Button size="lg" label={t("ogretici.benimYerimeYap")} testID="ogretici-benim-yerime"
              onPress={() => {
                // Web: öğe kendi işini yapar, dokunuş dinleyicisi / `tamam` ilerletir. Adımın kendi işi (`yap`) varsa o kullanılır.
                if (!adim.yap && adim.hedef && olcucu.bas(adim.hedef)) return;
                gec();
              }} />
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** Açık renk şerit: geçit açıkken HER ZAMAN çizilir (INC-A-61). `onLayout` → web'de altında o kadar yer açılır. */
function Serit({ pay, onCik, onYukseklik }: { pay: EdgeInsets; onCik: () => void; onYukseklik?: (h: number) => void }) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  return (
    <View style={[s.banner, { paddingTop: pay.top + d.space.xs, paddingLeft: d.layout.edge + pay.left, paddingRight: d.layout.edge + pay.right }]} testID="ogretici-tanitim-seridi"
      onLayout={(e: LayoutChangeEvent) => onYukseklik?.(e.nativeEvent.layout.height)}>
      <GraduationCap color={colors.background} size={d.control.icon + 2} />
      <Text style={s.bannerText}>{t("ogretici.serit")}</Text>
      <Pressable style={s.bannerButton} onPress={onCik} accessibilityRole="button" testID="ogretici-cik">
        <Text style={s.bannerButtonText}>{t("ogretici.cik")}</Text>
      </Pressable>
    </View>
  );
}

interface EkranOlcumu {
  adim: string | null;
  ekran: Dikdortgen;
  hedef: Olcum;
  /** Vurgu çerçevesinin yeri; öğenin hiçbir yeri görünmüyorsa `null`. */
  halka: Dikdortgen | null;
  /** Balonun söz ettiği öteki öğeler (`Adim.goster`). */
  goster: Olcum[];
  acil: Olcum[];
  pencere: AcikPencere | null;
  /** Hedef art arda kaç ölçümdür ekranda yok ya da soluk (DA-43: model paketi kurulu değil) — bir anlık soluklukta [İleri] yanıp sönmesin. */
  yok: number;
  /** Hedef ekranda ama soluk. */
  off: boolean;
  /** Adım, hedefi içermeyen pencere açıkken başladıysa balonun o pencereyi beklediği son an (pencere bir kez kapandıysa 0). */
  bekle: number;
  bekliyor: boolean;
}

/** Web: dokunuş örtüsü + vurgu + balon (yeri ölçülür). Ölçüm adım değişince ve kısa aralıkla (kaydırma / yerleşim / pencere değişir). */
function OlculuKatman({ o, olcucu, ustSinir }: { o: OgreticiDegeri; olcucu: HedefOlcucu; ustSinir: number }) {
  const { width } = useWindowDimensions();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const seritIlk = seritIlkYukseklik(d);
  const [olcum, setOlcum] = useState<EkranOlcumu | null>(null);
  const [yukseklik, setYukseklik] = useState(BALON_ILK_YUKSEKLIK);
  const [seritYuksekligi, setSeritYuksekligi] = useState(seritIlk);
  const adim = o.adim;
  // Ekranda OLMAYAN balonun ölçüsü eski adımındır: yeni adımda ilk tahmine döner (uzun metin sığmadıysa sonraki kısa adım yine denenir).
  // Ekrandakinin ölçüsüne dokunulmaz — boyu değişmezse `onLayout` yeniden gelmez.
  const cizilenRef = useRef<"balon" | "serit" | null>(null);
  useEffect(() => {
    if (cizilenRef.current !== "balon") setYukseklik(BALON_ILK_YUKSEKLIK);
    if (cizilenRef.current !== "serit") setSeritYuksekligi(seritIlk);
  }, [adim, seritIlk]);
  const kaydirilanRef = useRef<Adim | null>(null);
  useEffect(() => {
    const id = adim?.hedef ?? null;
    const olc = () => {
      const tam = olcucu.ekran();
      const ekran = { ...tam, y: tam.y + ustSinir, h: Math.max(0, tam.h - ustSinir) };
      const hedef = id ? olcucu.olc(id) : undefined;
      const halka = id && hedef ? halkaKutusu(hedef, olcucu.gorunurAlan(id), RING_OUTSET) : null;
      const pencere = olcucu.pencere(id);
      if (id && hedef && kaydirilanRef.current !== adim) {
        kaydirilanRef.current = adim; // adım başına BİR kez: kullanıcının kaydırmasıyla çekişmez
        if (!gorunurMu(ekran, hedef) || olcucu.ortulu(id)) olcucu.kaydir(id);
      }
      setOlcum((onceki) => {
        const off = !!id && !!hedef && olcucu.kapali(id);
        const yok = id && (!hedef || off) ? Math.min(HEDEF_YOK_ESIGI, (onceki?.adim === adim?.id ? onceki!.yok : 0) + 1) : 0;
        const ilk = onceki?.adim !== (adim?.id ?? null);
        const bekle = !id || !pencere || pencere.hedefIcinde ? 0 : ilk ? Date.now() + PENCERE_PAYI_MS : onceki!.bekle;
        const yeni: EkranOlcumu = { adim: adim?.id ?? null, ekran, hedef, halka, goster: (adim?.goster ?? []).map((h) => olcucu.olc(h)), acil: olcucu.acilDurdurlar(), pencere, yok, off, bekle, bekliyor: Date.now() < bekle };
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
  const tamGenislik = olcum.ekran.w - 2 * d.space.md;
  const balonAzami = !adim ? d.layout.dialog : d.large ? BALON_AZAMI * LARGE_SCALE : BALON_AZAMI;
  const yerBul = (b: Boyut) => balonYerlestir(olcum.ekran, hedef, olcum.acil, olcum.pencere?.dugmeler ?? [], b, width < 600, !adim);
  const balonYeri = olcum.bekliyor ? null : yerBul({ w: Math.min(balonAzami, tamGenislik), h: yukseklik });
  // DA-38 (K-G82-5): yan tutulan telefonda ACİL DURDUR kartı açıkken balon sığmaz → aynı adım tam genişlikte ince şerit olarak.
  const tekSatir = !balonYeri && !!adim && !olcum.bekliyor;
  const yer = tekSatir ? yerBul({ w: tamGenislik, h: seritYuksekligi }) : balonYeri;
  const skippable = olcum.yok >= HEDEF_YOK_ESIGI;
  cizilenRef.current = !yer ? null : tekSatir ? "serit" : "balon";
  return (
    <>
      {adim ? null : <View pointerEvents="none" testID="ogretici-dil-perdesi" style={[StyleSheet.absoluteFill, s.dimmed]} />}
      {(parcalar ?? []).map((p, i) => (
        // Dokunuşu YAKALAYAN örtü (düğme değil — boyutu deliğe göre; dokunma hedefi tabanı UYGULANMAZ, uygulanırsa ACİL DURDUR deliği daralır).
        <View key={i} testID="ogretici-karartma" accessible={false} onStartShouldSetResponder={() => true} onResponderRelease={o.yanlis}
          style={[s.blocker, { left: p.x, top: p.y, width: p.w, height: p.h }]} />
      ))}
      {hedef && parcalar && olcum.halka ? (
        <View pointerEvents="none" testID="ogretici-vurgu"
          style={[s.ring, { left: olcum.halka.x, top: olcum.halka.y, width: olcum.halka.w, height: olcum.halka.h }]} />
      ) : null}
      {yer ? (
        <View key={tekSatir ? "serit" : "balon"} testID={tekSatir ? "ogretici-serit-yeri" : "ogretici-balon-yeri"}
          style={{ position: "absolute", left: yer.x, top: yer.y, width: tekSatir ? tamGenislik : Math.min(balonAzami, tamGenislik) }}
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

export function TutorialLayer({ olcucu = Platform.OS === "web" ? webOlcucu : olcucusuz, children }: { olcucu?: HedefOlcucu; children?: ReactNode }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const s = useDesignStyles(createStyles);
  const [seritYuksekligi, setSeritYuksekligi] = useState(seritIlkYukseklik(useDesign()));
  const [bantYuksekligi, setBantYuksekligi] = useState(0);
  // INC-A-61 (1): şerit çizili ⟺ tanıtım geçidi AÇIK (depodan okunur, motordan değil). Katman söküldüğü an geçit kapanır.
  const serit = useTanitimDurumu().acik;
  const acik = !!o?.durum.bolum || serit;
  const saglayici = !!o;
  useEffect(() => (saglayici ? tanitimDeposu.seridiBagla() : undefined), [saglayici]);
  useAdimOlaylari(o, olcucu, acik);

  useMarkOnClose(acik); // tur kapandı: altındaki ekranın Başlat'ı çift basışın ikincisini almaz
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
    <View style={s.fill}>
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
            <View style={[s.card, { marginTop: insets.top, ...yanPay }]} accessibilityLiveRegion="assertive" testID="ogretici-kapanis-iletisi">
              <Text style={s.message}>
                {kapanis === "acilDurdur" ? t("ogretici.kapanis.acilDurdur")
                  : kapanis === "gercekKart" ? t("ogretici.kapanis.gercekKart") : t("ogretici.kapanis.durdurmaTeyitsiz")}
              </Text>
              <View style={s.actionsEnd}>
                <Button size="lg" label={t("ogretici.kapanis.tamam")} onPress={o.kapanisiOkundu} testID="ogretici-kapanis-tamam" />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      <SafeAreaInsetsContext.Provider key="uygulama" value={icInsets}>
        <TopBandHeightContext.Provider value={ustDolu ? bantYuksekligi : 0}>
          <View style={s.fill}>{children}</View>
        </TopBandHeightContext.Provider>
      </SafeAreaInsetsContext.Provider>
      {balonAkista ? (
        <View key="halka" ref={native.layerRef} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} testID="ogretici-halka-katmani">
          {native.rect ? (
            <View testID="ogretici-halka" style={[s.ring, { left: native.rect.x, top: native.rect.y, width: native.rect.w, height: native.rect.h }]} />
          ) : null}
        </View>
      ) : null}
      {acik && olcucu.olcer ? (
        <TopLayer key="katman">
          <View style={[StyleSheet.absoluteFill, Platform.OS === "web" && webKatman]} pointerEvents="box-none" testID="ogretici-katmani">
            <OlculuKatman o={o} olcucu={olcucu} ustSinir={serit ? seritYuksekligi : insets.top} />
            {serit ? (
              <View style={s.bannerSlot} pointerEvents="box-none">
                <Serit pay={insets} onCik={o.cik} onYukseklik={setSeritYuksekligi} />
              </View>
            ) : null}
          </View>
        </TopLayer>
      ) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    fill: { flex: 1 },
    closing: { opacity: 0.6 },
    blocker: { position: "absolute" },
    dimmed: { backgroundColor: colors.scrim },
    ring: { position: "absolute", borderWidth: 3, borderColor: colors.accent, borderRadius: radius.control + RING_OUTSET },
    bannerSlot: { position: "absolute", top: 0, left: 0, right: 0 },
    banner: { flexDirection: "row", alignItems: "center", gap: d.space.md, paddingBottom: d.space.xs, backgroundColor: colors.text },
    bannerText: { flex: 1, color: colors.background, fontSize: d.type.body, fontWeight: "700" },
    bannerButton: {
      flexShrink: 0, minHeight: d.control.min, justifyContent: "center", paddingHorizontal: d.space.lg, borderRadius: radius.control, borderWidth: 1,
      borderColor: colors.background,
    },
    bannerButtonText: { color: colors.background, fontSize: d.type.body, fontWeight: "600" },
    card: {
      gap: d.space.sm, paddingVertical: d.space.md, paddingHorizontal: d.space.lg, borderRadius: radius.panel, borderWidth: 1,
      borderColor: colors.controlLine, backgroundColor: colors.surfaceAlt, ...elevation("floating"),
    },
    // Alçak ekranda balona yer yoksa: metin ile düğmeler yan yana tek şerit (DA-38).
    cardStrip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingVertical: d.space.xs },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    message: { color: colors.text, fontSize: d.type.row, lineHeight: Math.round(d.type.row * 1.45) },
    messageStrip: { flex: 1, minWidth: 240 },
    warning: { color: colors.warn, fontSize: d.type.body, fontWeight: "600" },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: d.space.sm },
    actionsEnd: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: d.space.sm, marginLeft: "auto" },
    question: { padding: d.layout.pad, gap: d.space.md, backgroundColor: colors.surface },
    questionHead: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    questionIcon: { width: d.control.icon + 4 },
    questionTitle: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    questionActions: {
      flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: d.space.sm, marginHorizontal: -d.layout.pad, marginTop: d.space.xs,
      paddingTop: d.space.md, paddingHorizontal: d.layout.pad, borderTopWidth: 1, borderTopColor: colors.line,
    },
    questionStacked: { flexDirection: "column", flexWrap: "nowrap", alignItems: "stretch" },
  });

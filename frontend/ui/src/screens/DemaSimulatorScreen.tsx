// Author: mertaygn, cglrgrkn
import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, Platform, Text, useWindowDimensions, ActivityIndicator } from "react-native";
import { WebView } from "react-native-webview";
import { Button } from "@/components/ui/Button";
import { InfoLine } from "@/components/ui/InfoLine";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { serviceConfig } from "@/services/config";
import { dilParametresiEkle } from "@/services/apiClient";
import { RefreshCcw } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { EFieldBar } from "@/components/domain/EFieldBar";
import { Tabs } from "@/components/ui/Tabs";
import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { PAGE_START, useScrollTo } from "@/context/ScrollToContext";
import { useBackTarget } from "@/context/SubPageContext";
import { useKeyboard } from "@/hooks/useKeyboard";
import { useStudioBridge } from "@/hooks/useStudioBridge";
import { useTwinBridge } from "@/hooks/useTwinBridge";
import { liveSessionPatient } from "@/utils/liveSession";
import { speciesKey } from "@/utils/species";
import { STUDIO_BACK, type PagePart } from "@/services/studioBridge";
import { hazirMi, ikizPaketiVarMi, kanalIletisi } from "@/services/twinBridge";

/** DI2: ikiz paketi keşif sonucu (adres → var mı) — oturum boyunca bellekte (görünüm seçimi sekmeye her dönüşte sonradan belirmesin). */
export const ikizKesifOnbellegi = new Map<string, boolean>();

/** Y812: Studio'ya bobin durumu dışında yalnız ölçülen akımlar gider; kamera, arşiv, hedef ve konum hastaya aittir. */
const STUDIO_CAPABILITIES = ["sensor"] as const;

/** `account`: oturumdaki hesabın anahtarı; Studio'nun son projeleri hesap başına saklanır. Hesap değişince ekran yeniden kurulur (`PemfApp`). */
export function DemaSimulatorScreen({ account = "" }: { account?: string }) {
  const s = useDesignStyles(createStyles);
  const { t } = useTranslation();
  const [key, setKey] = useState(0); // WebView'ı yeniden yüklemek için
  // I18N (Y159): simülatör ayrı sayfa — dili başlıkla değil URL'de (`?dil=`) alır; dil değişince çerçeve yeniden yüklenir.
  const { i18n } = useTranslation();
  // Sayfa (hocanın Studio'su, ayrı derleme) yavaş yüklenir → boş kutu yerine "yükleniyor" göster.
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { height } = useWindowDimensions();
  const { contentWidth } = useResponsive();
  // Yenile: overlay'i tekrar göster + iframe/WebView'i remount et.
  const reload = () => { setLoading(true); setFailed(false); setKey(k => k + 1); };
  // Y845: Studio boyunu bilgisayarda da bildirir → çerçevenin kendi kaydırma çubuğu olmaz, uygulamanın tek sayfası kayar.
  // KÖK NEDEN: WebView dikey dokunuş jestlerini yutuyor → ne dış ScrollView ne de simülatör
  // kayıyordu; ayrıca sabit yükseklik simülatör sayfasından kısaydı → alt kontroller kesik.
  // ÇÖZÜM: WebView'i İÇERİĞİNİN TAM yüksekliğine büyüt (sayfa boyunu kendisi bildirir) → dış AppShell ScrollView'i tüm sayfayı kaydırır,
  // WebView kaymaz. Ölçüm gelene kadar cömert fallback (kesilme yerine fazladan boşluk daha iyi).
  // Y812: `nestedScrollEnabled` açıkken Android WebView'ı dış sayfanın kaydırmasını durdurur. Studio'da yalnız parmak 3B sahneyi yana doğru
  // döndürürken (sayfa `dokunus` der) açılır; dikey sürükleme her yerde sayfayı kaydırır.
  // [S7 adım 11 / ekranB-11] Yükseklik state'e KİLİTLENMİYOR: ilk render'daki pencere
  // yüksekliğine sabitlendiği için PC penceresi küçültülünce/cihaz yan yatınca iframe ekranı
  // aşıyor, alt kontroller kesiliyordu. Ölçüm gelirse (postMessage) o kullanılır, YOKSA pencere
  // yüksekliğinden CANLI türetilir.
  const [olculenH, setOlculenH] = useState<number | null>(null);
  // Dar içerikte simülasyon sayfası tek sütundur (çizim üstte, ayarlar altta): çerçeve ikisini de kaydırmadan gösterecek boyda.
  // Telefon ve tablette 2.4.4'ün bilgisayardaki sayfası boyunu hiç bildirmez ve tablet eninde bu boydan 57–109 px uzundur: pay bırakılır, yoksa
  // alttaki yazılara ulaşılamaz (yeni sayfa boyunu hemen bildirir, pay görünmez).
  const pageHeight = Math.max(contentWidth < SIDE_BY_SIDE_MIN ? 940 : 520, Math.round(height * 0.78));
  const webHeight = olculenH ?? (Platform.OS === "web" ? pageHeight : pageHeight + 120);
  const setWebHeight = setOlculenH;
  const [sahneTutuluyor, setSahneTutuluyor] = useState(false);

  // apiBaseUrl'den base URL'yi çıkar: http://IP:8000/api → http://IP:8000
  const baseUrl = serviceConfig.apiBaseUrl
    .replace(/\/api\/?$/, "")       // /api sonunu kaldır
    .replace(/\/$/, "");            // trailing slash kaldır
  // Y812: sekme hocanın Studio'sunu açar (`/simulator/`). İkiz paketi (`/ikiz/`, DI2 · sözleşme v2) VARSA iki görünüm arasında seçim çıkar;
  // paketsiz sürümde (bugün) seçim yoktur. Keşif sonucu adres başına bellekte tutulur, her yeniden yüklemede yeniden sorulur.
  const [ikizVar, setIkizVar] = useState<boolean>(() => ikizKesifOnbellegi.get(baseUrl) === true);
  const [gorunum, setGorunum] = useState<"studio" | "ikiz">("studio");
  const [visit, setVisit] = useState(0); // görünüm kaç kez değişti
  const ikiz = ikizVar && gorunum === "ikiz";
  useEffect(() => {
    let iptal = false;
    void ikizPaketiVarMi(baseUrl).then((v) => {
      ikizKesifOnbellegi.set(baseUrl, v);
      if (!iptal) setIkizVar(v);
    });
    return () => {
      iptal = true;
    };
  }, [baseUrl, key]);
  const sayfaKoku = ikiz ? `${baseUrl}/ikiz/` : `${baseUrl}/simulator/`;
  // `yerel=1`: telefonun WebView'ı sayfayı üst belge olarak açar; sunucu orada CSP `sandbox` yönergesini koymaz (`api_server._simulator_csp`).
  const simulatorKaynak = dilParametresiEkle(`${sayfaKoku}index.html${Platform.OS === "web" || ikiz ? "" : "?yerel=1"}`);
  // İki görünümün çerçevesi AYRI anahtar taşır (görünüm değişince çerçeve yeniden kurulur, eski çerçeveye ileti gitmez); `ikiz:` öneki
  // tanımlayıcıdır (K-2: sona eklenen sözcük ekran metni sayılıyordu). `visit`: el sıkışmadan bırakılan görünümden dönülen sayfa yeni
  // belgedir; eski anahtarı taşırsa ne kanalını alır ne de yüklenmesi ilk yükleme sayılır ("başka adrese geçti" uyarısı).
  const cerceveAnahtari = `${ikiz ? "ikiz:" : ""}${key}.${visit}:${i18n.language}`;

  // GA (istem 53) A4 — KÖPRÜ (sözleşme v1): el sıkışan çerçeveye SALT OKUR `pemf.ikiz.durum` (2 Hz); ikize ayrıca `pemf.ikiz.alan`. Çerçeveden
  // `hazir` ve (yalnız Studio'dan) `studioBridge.ts`te adı geçen işler tanınır — cihaza KOMUT YOLU YOK. Y812: Studio da ikiz gibi yalıtılmış
  // çerçevede koşar, aşağıdaki el sıkışma ve gezinme kilidi iki görünüm için de geçerlidir.
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const webViewRef = useRef<{ postMessage: (m: string) => void } | null>(null);
  const [yuklenen, setYuklenen] = useState<string | null>(null);
  // S-DI.11 GÜVENLİK (istem 110 R1 · DI2 incelemesi): yalıtılmış ikiz çerçevesine ileti "*" hedefle gider ("null" köken hedeflenemez);
  // `sandbox` çerçeve İÇİ gezinmeyi engellemez → ikiz belgesi başka adrese giderse durum / canlı yayın / KAMERA kareleri yeni belgeye
  // giderdi. Aynı çerçeve anahtarında İKİNCİ yükleme (gezinme) köprüyü KAPATIR (gonder → null: durum turu, abonelik, kamera biter;
  // gelen ileti yok sayılır) ve eylem söyleyen ileti görünür; "Yeniden yükle" yeni anahtar kurar.
  const [gezinen, setGezinen] = useState<string | null>(null);
  // R4-A.2 (2.4.1 R4 mercek A · istem 120 R2): kilit yalnız YENİ belgenin `load`'una bağlıydı → `load`'u askıda tutan gezinmiş (ele
  // geçirilmiş) ikiz belgesi "*" hedefli durum / kamera iletilerini süresiz okurdu. Artık ikize HİÇBİR ileti el sıkışmadan (ilk
  // `pemf.ikiz.hazir`) önce gitmez; web'de iletiler YALNIZ o belgeye devredilen MessageChannel portundan (aynı çerçevede ikinci `hazir`
  // kanal AÇMAZ — gezinen belge port alamaz); yerelde ikiz kökü dışına gezinme ENGELLENİR ve köprü kapanır.
  const [engellenen, setEngellenen] = useState<string | null>(null);
  const kopruKapali = gezinen === cerceveAnahtari || engellenen === cerceveAnahtari;
  const kanalRef = useRef<{ anahtar: string; port: MessagePort | null } | null>(null);
  const [kanal, setKanal] = useState<{ anahtar: string; port: MessagePort | null } | null>(null);
  const elSikisti = kanal !== null && kanal.anahtar === cerceveAnahtari;
  const elSik = (port: MessagePort | null) => {
    kanalRef.current = { anahtar: cerceveAnahtari, port };
    setKanal(kanalRef.current);
  };
  useEffect(() => {
    // Çerçeve değişince / köprü kapanınca / ekrandan çıkınca eski kanal kapanır (kapalı porta ileti gitmez).
    const port = kanal?.port;
    return port ? () => port.close() : undefined;
  }, [kanal, cerceveAnahtari, kopruKapali]);
  const yuklendi = () => {
    if (yuklenen === cerceveAnahtari) setGezinen(cerceveAnahtari);
    else setYuklenen(cerceveAnahtari);
  };
  // DI2 · Y812: sayfa web'de YALITILMIŞ çerçevede (`sandbox`, köken "null") → el sıkışma iletisi "*" hedefle yalnız o çerçeve penceresine
  // gider, gelen ileti KAYNAK pencereyle + "null" kökenle denetlenir; sonrası porttan.
  const gonder = useMemo(() => {
    if (yuklenen !== cerceveAnahtari || kopruKapali || !elSikisti) return null;
    if (Platform.OS === "web") {
      const port = (kanal as { port: MessagePort }).port;
      return (m: string) => port.postMessage(m);
    }
    return (m: string) => webViewRef.current?.postMessage(m);
  }, [yuklenen, cerceveAnahtari, kopruKapali, elSikisti, kanal]);
  const { gelen } = useTwinBridge(gonder, ikiz ? undefined : STUDIO_CAPABILITIES);

  // Y812: Studio'nun istekleri (Elmer, dosya, bilimsel kaynak, saklanan iki kayıt, telefonda sayfa boyu). İkizden istek kabul edilmez.
  const scrollTo = useScrollTo();
  const frameRef = useRef<View>(null);
  // Sayfa kendisi kaymaz: göstermek istediği bölümü (yazı alanı, seçilen başlık) söyler, uygulamanın sayfası oraya kayar. Yeni sayfa boyu
  // önce yerleşsin diye çizimden sonra istenir; klavye açılınca alan daraldığı için bir kez daha bakılır.
  const [part, setPart] = useState<PagePart | null>(null);
  const keyboardOpen = useKeyboard().acik;
  const show = () => {
    if (part) scrollTo({ measureInWindow: (cb) => frameRef.current?.measureInWindow((x, y, w) => cb(x, y + part.top, w, part.height)) }, { ifHidden: true });
  };
  const showPart = useRef(show);
  showPart.current = show;
  useEffect(() => showPart.current(), [part]);
  useEffect(() => { if (keyboardOpen) showPart.current(); }, [keyboardOpen]);
  const [innerPage, setInnerPage] = useState<string | null>(null); // sayfası Studio'nun ana sayfasında olmayan çerçeve
  const studioIstegi = useStudioBridge({
    onHeight: setWebHeight, onHold: setSahneTutuluyor, onTop: () => scrollTo(PAGE_START), onShow: setPart,
    onPlace: (inner) => setInnerPage(inner ? cerceveAnahtari : null),
  }, account);
  useBackTarget(gonder !== null && innerPage === cerceveAnahtari, () => gonder?.(STUDIO_BACK));
  useEffect(() => {
    const port = kanal?.port;
    if (ikiz || !port) return undefined;
    const dinle = (e: MessageEvent) => studioIstegi(e.data, (m) => port.postMessage(m));
    port.addEventListener("message", dinle);
    port.start(); // dinleyici takılana dek gelen iletiler portta bekler
    return () => port.removeEventListener("message", dinle);
  }, [ikiz, kanal, studioIstegi]);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const dinle = (e: MessageEvent) => {
      const w = iframeRef.current?.contentWindow;
      if (kopruKapali || !e.source || e.source !== w || e.origin !== "null") return;
      if (kanalRef.current?.anahtar !== cerceveAnahtari && hazirMi(e.data)) {
        // R4-A.2: TEK el sıkışma — port yalnız bu belgeye aktarılır ("null" köken hedeflenemez; aktarılan port başka belgeye geçmez)
        const k = new MessageChannel();
        w.postMessage(JSON.stringify(kanalIletisi()), "*", [k.port2]);
        elSik(k.port1);
      }
      gelen(e.data);
    };
    window.addEventListener("message", dinle);
    return () => window.removeEventListener("message", dinle);
  }, [gelen, kopruKapali, cerceveAnahtari]);
  // R4-A.2 (yerel): sayfanın kökü dışına ÜST çerçeve gezinmesi ENGELLENİR ve köprü kapanır (alt çerçeve köprüye erişemez — izinli)
  const gezinmeDenetimi = (r: { url: string; isTopFrame?: boolean }): boolean => {
    if (!r.isTopFrame || r.url.startsWith(sayfaKoku)) return true;
    setEngellenen(cerceveAnahtari);
    return false;
  };

  // Yenile düğmesi sayfa gelmeden (ya da gelmezse) ve köprü kapanınca gereklidir; ikizde her zaman başlığın yanında durur.
  const reloadButton = (
    <Button
      variant="secondary"
      icon={<RefreshCcw />}
      label={t("dema.yenile")}
      accessibilityLabel={ikiz ? t("dema.ikizYenidenYukle") : t("dema.yenidenYukleEtiketi")}
      onPress={reload}
    />
  );

  // 2.4.5 #6: canlı görünüm süren seansı çizer → seans varken satır onun hastasına bakar (türü bilinmiyorsa yazılmaz), yoksa seçili hastaya.
  const secili = useAppNav().selectedPatient;
  const { snapshot } = useLiveData();
  const seansVar = snapshot?.activeTreatment?.isActive === true;
  const hastaTuru = (seansVar ? liveSessionPatient(snapshot) : secili)?.species;
  const baskaTur = !ikiz && !!hastaTuru && speciesKey(hastaTuru) !== "cat";

  return (
    <Page>
      {ikizVar ? (
        <Tabs
          items={[{ key: "studio", label: t("dema.gorunumStudio") }, { key: "ikiz", label: t("dema.ikizBaslik") }]}
          value={gorunum}
          onChange={(g) => {
            setLoading(true);
            setFailed(false);
            setOlculenH(null);
            setVisit((n) => n + 1);
            setGorunum(g);
          }}
          label={t("dema.gorunum")}
          testID="simulasyon-gorunum"
        />
      ) : null}
      {ikiz ? (
        <Panel title={t("dema.ikizBaslik")} action={reloadButton}>
          <InfoLine text={t("dema.ikizEtiketi")} />
          {kopruKapali ? <Notice tone="warn" text={engellenen === cerceveAnahtari ? t("dema.ikizGezinmeEngellendi") : t("dema.ikizGezindi")} /> : null}
        </Panel>
      ) : null}
      {!ikiz && kopruKapali && !loading && !failed ? (
        <Notice tone="warn" text={engellenen === cerceveAnahtari ? t("dema.gezinmeEngellendi") : t("dema.gezindi")} action={reloadButton} />
      ) : null}
      {baskaTur ? <InfoLine text={seansVar ? t("dema.standartKediSeans") : t("dema.standartKedi")} /> : null}

      {/* CANLI E-ALANI (2026-08-06): simülatörün yanında gerçek cihazın ürettiği alan.
          Analiz bağlamı + aktif seans yoksa kendini render ETMEZ (bkz. EFieldBar). */}
      <EFieldBar />

      <View ref={frameRef} style={[s.frame, { height: webHeight }]} testID="simulasyon-cerceve">
        {Platform.OS === "web" ? (
          <iframe
            key={cerceveAnahtari}
            src={simulatorKaynak}
            style={{ width: "100%", height: "100%", border: "none" }}
            title={ikiz ? t("dema.ikizBaslik") : t("dema.baslik")}
            // DI2 (sözleşme v2 §2) · Y812: sayfa uygulama penceresine / depolarına / kimliğe erişemez (aynı köken izni YOK). Studio'nun ayar
            // formları gönderim olayı ister (`allow-forms`); gönderimin kendisini CSP `form-action 'none'` kapatır.
            sandbox={ikiz ? "allow-scripts" : "allow-scripts allow-forms"}
            ref={iframeRef}
            onLoad={() => {
              setLoading(false);
              yuklendi();
            }}
          />
        ) : (
          <WebView
            key={cerceveAnahtari}
            ref={webViewRef as never}
            source={{ uri: simulatorKaynak }}
            style={s.webview}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            startInLoadingState={false}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => {
              setLoading(false);
              yuklendi();
            }}
            scalesPageToFit={true}
            nestedScrollEnabled={ikiz || sahneTutuluyor}
            onMessage={(e) => {
              const veri = e.nativeEvent.data;
              const h = ikiz ? parseInt(veri, 10) : NaN;
              if (!isNaN(h) && h > 240 && h < 12000) setWebHeight(h);
              if (kopruKapali) return;
              // R4-A.2: yerelde de ileti İLK `hazir`dan sonra (port yok — gezinme aşağıda engellenir)
              if (kanalRef.current?.anahtar !== cerceveAnahtari && hazirMi(veri)) elSik(null);
              gelen(veri); // GA: yalnız `pemf.ikiz.hazir` tanınır
              const kanalim = kanalRef.current;
              if (ikiz || kanalim?.anahtar !== cerceveAnahtari) return;
              studioIstegi(veri, (m) => {
                if (kanalRef.current === kanalim) webViewRef.current?.postMessage(m); // yanıt gelene dek çerçeve değiştiyse gitmez
              });
            }}
            onShouldStartLoadWithRequest={gezinmeDenetimi}
            injectedJavaScriptBeforeContentLoaded={`
              (function(){
                // device-width: sayfa KENDİ dar yerleşimini kullanır — width=1024 zorlaması geniş yerleşimi küçültüp bozuyordu.
                var m=document.querySelector('meta[name=viewport]');
                if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}
                m.setAttribute('content','width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
              })(); true;
            `}
            // İkizin boyunu uygulama ölçer; Studio kendi boyunu bildirir (`pemf.studio.sayfa`).
            injectedJavaScript={!ikiz ? undefined : `
              (function(){
                // Yatay taşmayı (iç içe geçen yazı/kaydırma) kesin engelle.
                var s=document.createElement('style');
                s.innerHTML='html,body,#root{overflow-x:hidden!important;max-width:100vw!important}img,canvas,svg{max-width:100%!important;height:auto}';
                (document.head||document.documentElement).appendChild(s);
                // İçeriğin TAM yüksekliğini RN'e bildir → WebView içeriğe göre büyür, dış
                // ScrollView tüm simülatör sayfasını kaydırır (WebView jesti yutup kilitlemez).
                function postH(){
                  try {
                    var h = Math.max(document.body.scrollHeight||0, document.documentElement.scrollHeight||0, document.body.offsetHeight||0);
                    if (h && window.ReactNativeWebView) window.ReactNativeWebView.postMessage(String(h));
                  } catch(e){}
                }
                window.addEventListener('load', postH);
                window.addEventListener('resize', postH);
                [300,800,1500,3000].forEach(function(t){ setTimeout(postH, t); });
                try { new ResizeObserver(postH).observe(document.body); } catch(e){}
              })(); true;
            `}
            onError={() => setFailed(true)}
          />
        )}
        {loading || failed ? (
          <View style={s.overlay}>
            {failed ? null : <ActivityIndicator size="large" color={colors.accent} />}
            <Text style={s.status}>{failed ? t("dema.yuklenemedi") : ikiz ? t("dema.ikizYukleniyor") : t("dema.yukleniyor")}</Text>
            {failed ? null : <Text style={s.note}>{t("dema.ilkAcilis")}</Text>}
            {ikiz ? null : <Text style={s.note}>{t("dema.egitimEtiketi")}</Text>}
            {ikiz ? null : reloadButton}
          </View>
        ) : null}
      </View>
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    frame: { backgroundColor: colors.background, borderRadius: radius.panel, overflow: "hidden" },
    webview: { flex: 1, backgroundColor: "transparent" },
    overlay: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center",
      gap: d.space.md,
      padding: d.layout.pad,
      backgroundColor: colors.background,
    },
    status: { color: colors.text, fontSize: d.type.row, fontWeight: "600", textAlign: "center" },
    note: { color: colors.textSecondary, fontSize: d.type.small, textAlign: "center" },
  });

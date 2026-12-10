// Author: mertaygn, cglrgrkn
import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, Platform, Text, TouchableOpacity, useWindowDimensions, ActivityIndicator } from "react-native";
import { WebView } from "react-native-webview";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography, radius, rf, rs, layoutMax } from "@/theme/tokens";
import { serviceConfig } from "@/services/config";
import { dilParametresiEkle } from "@/services/apiClient";
import { RefreshCcw } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { EFieldBar } from "@/components/domain/EFieldBar";
import { useIkizKoprusu } from "@/hooks/useIkizKoprusu";
import { ikizPaketiVarMi } from "@/services/ikizKoprusu";

/** DI2: ikiz paketi keşif sonucu (adres → var mı) — oturum boyunca bellekte (sekmeye her dönüşte DEMA ↔ ikiz sıçraması olmasın). */
export const ikizKesifOnbellegi = new Map<string, boolean>();

export function DemaSimulatorScreen() {
  const { t } = useTranslation();
  const [key, setKey] = useState(0); // WebView'ı yeniden yüklemek için
  // I18N (Y159): simülatör ayrı sayfa — dili başlıkla değil URL'de (`?dil=`) alır; dil değişince çerçeve yeniden yüklenir.
  const { i18n } = useTranslation();
  // İlk açılışta simülatör (ayrı Vite app) yavaş yüklenir → boş kutu yerine "yükleniyor" göster.
  const [loading, setLoading] = useState(true);
  const { height } = useWindowDimensions();
  // Yenile: overlay'i tekrar göster + iframe/WebView'i remount et.
  const reload = () => { setLoading(true); setKey(k => k + 1); };
  // KÖK NEDEN: WebView dikey dokunuş jestlerini yutuyor → ne dış ScrollView ne de simülatör
  // kayıyordu; ayrıca sabit yükseklik simülatör sayfasından kısaydı → alt kontroller kesik.
  // ÇÖZÜM: WebView'i İÇERİĞİNİN TAM yüksekliğine büyüt (postMessage ile ölç) + nestedScrollEnabled
  // → dış AppShell ScrollView'i tüm sayfayı kaydırır, WebView scroll'u kilitlemez. Ölçüm gelene
  // kadar cömert fallback (kesilme yerine fazladan boşluk daha iyi).
  // [S7 adım 11 / ekranB-11] Yükseklik state'e KİLİTLENMİYOR: ilk render'daki pencere
  // yüksekliğine sabitlendiği için PC penceresi küçültülünce/cihaz yan yatınca iframe ekranı
  // aşıyor, alt kontroller kesiliyordu. Ölçüm gelirse (postMessage) o kullanılır, YOKSA pencere
  // yüksekliğinden CANLI türetilir.
  const [olculenH, setOlculenH] = useState<number | null>(null);
  const webHeight = olculenH ?? Math.max(rs(480), Math.round(height * 0.78));
  const setWebHeight = setOlculenH;

  // apiBaseUrl'den base URL'yi çıkar: http://IP:8000/api → http://IP:8000
  const baseUrl = serviceConfig.apiBaseUrl
    .replace(/\/api\/?$/, "")       // /api sonunu kaldır
    .replace(/\/$/, "");            // trailing slash kaldır
  // DI2 (istem 98 · sözleşme v2): ikiz paketi (`/ikiz/`) VARSA dijital ikiz, YOKSA DEMA (`/simulator/`). Paketsiz sürümde (bugün) DEMA yolu
  // BİREBİR ve beklemesiz; keşif sonucu adres başına bellekte tutulur → sonraki açılışta doğru çerçeve hemen; her yeniden yüklemede yeniden
  // sorulur (paket sonradan geldiyse / gittiyse çerçeve değişir).
  const [ikiz, setIkiz] = useState<boolean>(() => ikizKesifOnbellegi.get(baseUrl) === true);
  useEffect(() => {
    let iptal = false;
    void ikizPaketiVarMi(baseUrl).then((v) => {
      ikizKesifOnbellegi.set(baseUrl, v);
      if (!iptal) setIkiz(v);
    });
    return () => {
      iptal = true;
    };
  }, [baseUrl, key]);
  const simulatorUrl = ikiz ? `${baseUrl}/ikiz/index.html` : `${baseUrl}/simulator/index.html`;
  // Ekranda yazan adres AYNI kalır (parametresiz); çerçeve dil parametreli adresi yükler.
  const simulatorKaynak = dilParametresiEkle(simulatorUrl);
  // İkiz çerçevesi DEMA'dan AYRI anahtar (paket keşfi sonradan gelince çerçeve yeniden kurulur, eski çerçeveye ileti gitmez); `ikiz:` öneki
  // tanımlayıcıdır (K-2: sona eklenen sözcük ekran metni sayılıyordu).
  const cerceveAnahtari = ikiz ? `ikiz:${key}:${i18n.language}` : `${key}:${i18n.language}`;

  // GA (istem 53) A4 — DİJİTAL İKİZ KÖPRÜSÜ (sözleşme v1): yüklenen çerçeveye SALT OKUR `pemf.ikiz.durum` (2 Hz) + ikiz `pemf.ikiz.hazir`
  // deyince `pemf.ikiz.alan`. Çerçeveden YALNIZ `hazir` tanınır — komut yolu YOK. DEMA iletileri yok sayar (hazir demez → alan hesabı başlamaz).
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const webViewRef = useRef<{ postMessage: (m: string) => void } | null>(null);
  const [yuklenen, setYuklenen] = useState<string | null>(null);
  // S-DI.11 GÜVENLİK (istem 110 R1 · DI2 incelemesi): yalıtılmış ikiz çerçevesine ileti "*" hedefle gider ("null" köken hedeflenemez);
  // `sandbox` çerçeve İÇİ gezinmeyi engellemez → ikiz belgesi başka adrese giderse durum / canlı yayın / KAMERA kareleri yeni belgeye
  // giderdi. Aynı çerçeve anahtarında İKİNCİ yükleme (gezinme) köprüyü KAPATIR (gonder → null: durum turu, abonelik, kamera biter;
  // gelen ileti yok sayılır) ve eylem söyleyen ileti görünür; "Yeniden yükle" yeni anahtar kurar. DEMA (köken hedefli) BİREBİR.
  const [gezinen, setGezinen] = useState<string | null>(null);
  const kopruKapali = ikiz && gezinen === cerceveAnahtari;
  const yuklendi = () => {
    if (ikiz && yuklenen === cerceveAnahtari) setGezinen(cerceveAnahtari);
    else setYuklenen(cerceveAnahtari);
  };
  const koken = useMemo(() => {
    try {
      return new URL(simulatorUrl).origin;
    } catch {
      return null;
    }
  }, [simulatorUrl]);
  // DI2: ikiz web'de YALITILMIŞ çerçevede (`sandbox="allow-scripts"`, köken "null") → hedef köken "*" (ileti yalnız o çerçeve penceresine
  // gider) ve gelen ileti KAYNAK pencereyle + "null" kökenle denetlenir. DEMA yolu BİREBİR (aynı köken + köken denetimi).
  const hedefKoken = ikiz ? "*" : koken;
  const beklenenKoken = ikiz ? "null" : koken;
  const gonder = useMemo(() => {
    if (yuklenen !== cerceveAnahtari || kopruKapali) return null;
    if (Platform.OS === "web") {
      return (m: string) => {
        const w = iframeRef.current?.contentWindow;
        if (w && hedefKoken) w.postMessage(m, hedefKoken);
      };
    }
    return (m: string) => webViewRef.current?.postMessage(m);
  }, [yuklenen, cerceveAnahtari, hedefKoken, kopruKapali]);
  const { gelen } = useIkizKoprusu(gonder);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const dinle = (e: MessageEvent) => {
      if (kopruKapali || !e.source || e.source !== iframeRef.current?.contentWindow || e.origin !== beklenenKoken) return;
      gelen(e.data);
    };
    window.addEventListener("message", dinle);
    return () => window.removeEventListener("message", dinle);
  }, [gelen, beklenenKoken, kopruKapali]);

  return (
    <View style={styles.container}>
      <Card style={styles.headerCard}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{ikiz ? t("dema.ikizBaslik") : t("dema.baslik")}</Text>
            {/* D1.91 · A-37 (sahip): simülatör tanıtım/eğitim aracıdır — "canlı izleme" demez. DI2: ikiz yalnız gösterim, alan model tahmini. */}
            <Text style={styles.muted}>
              {ikiz ? t("dema.ikizEtiketi") : t("dema.egitimEtiketi")}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={reload}
            accessibilityRole="button"
            accessibilityLabel={ikiz ? t("dema.ikizYenidenYukle") : t("dema.yenidenYukleEtiketi")}
          >
            <RefreshCcw color={colors.textMuted} size={18} />
          </TouchableOpacity>
        </View>
        <Text style={styles.urlText}>{simulatorUrl}</Text>
        {kopruKapali ? <Text style={styles.kopruKapali}>{t("dema.ikizGezindi")}</Text> : null}
      </Card>

      {/* CANLI E-ALANI (2026-08-06): simülatörün yanında gerçek cihazın ürettiği alan.
          Analiz bağlamı + aktif seans yoksa kendini render ETMEZ (bkz. EFieldBar). */}
      <EFieldBar />

      <View style={[styles.simulatorContainer, { height: webHeight }]}>
        {Platform.OS === "web" ? (
          <iframe
            key={cerceveAnahtari}
            src={simulatorKaynak}
            style={{ width: "100%", height: "100%", border: "none", borderRadius: 8 }}
            title={ikiz ? t("dema.ikizBaslik") : "DEMA Simulator"}
            // DI2 (sözleşme v2 §2): ikiz uygulama penceresine / depolarına / kimliğe erişemez (aynı köken izni YOK); DEMA BİREBİR.
            sandbox={ikiz ? "allow-scripts" : undefined}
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
            style={styles.webview}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            startInLoadingState={false}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => {
              setLoading(false);
              yuklendi();
            }}
            scalesPageToFit={true}
            nestedScrollEnabled={true}
            onMessage={(e) => {
              const h = parseInt(e.nativeEvent.data, 10);
              if (!isNaN(h) && h > 240 && h < 12000) setWebHeight(h);
              gelen(e.nativeEvent.data); // GA: yalnız `pemf.ikiz.hazir` tanınır
            }}
            injectedJavaScriptBeforeContentLoaded={`
              (function(){
                // Simülatör Tailwind-responsive (sm:640/md:768). device-width vererek app KENDİ
                // mobil layout'unu kullanır — width=1024 zorlaması desktop-layout'u küçültüp bozuyordu.
                var m=document.querySelector('meta[name=viewport]');
                if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}
                m.setAttribute('content','width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
              })(); true;
            `}
            injectedJavaScript={`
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
            onError={() => setLoading(false)}
          />
        )}
        {loading && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>{ikiz ? t("dema.ikizYukleniyor") : t("dema.yukleniyor")}</Text>
            <Text style={styles.loadingHint}>{t("dema.ilkAcilis")}</Text>
          </View>
        )}
      </View>
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
    width: "100%",
    maxWidth: layoutMax.icerik,
    alignSelf: "center",
  },
  headerCard: {
    gap: spacing.xs,
  },
  title: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: "800",
  },
  muted: {
    color: colors.textMuted,
    fontSize: typography.body,
  },
  simulatorContainer: {
    backgroundColor: colors.bgAlt,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    overflow: "hidden",
  },
  webview: {
    flex: 1,
    backgroundColor: "transparent",
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bgAlt,
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.text,
    fontSize: typography.body,
    fontWeight: "700",
    marginTop: spacing.sm,
  },
  loadingHint: {
    color: colors.textMuted,
    fontSize: rf(12),
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  refreshBtn: {
    padding: spacing.sm,
    backgroundColor: colors.bgAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  urlText: {
    color: colors.textSubtle,
    fontSize: rf(10),
    fontFamily: "monospace",
    marginTop: spacing.xs,
  },
  kopruKapali: {
    color: colors.warning,
    fontSize: typography.caption,
    fontWeight: "700",
    marginTop: spacing.xs,
  },
});

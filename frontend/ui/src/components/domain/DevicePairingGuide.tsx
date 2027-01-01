// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RefreshCw } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { KeyboardRoom } from "@/components/ui/KeyboardRoom";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { ModalToast } from "@/components/ui/ModalToast";
import { onBack, TapGuardLayer, useClosingWindow } from "@/components/ui/TapGuardLayer";
import { useWindowTurn } from "@/hooks/useWindowTurn";
import { PairingQrScanner } from "@/components/domain/PairingQrScanner";
import { Notice } from "@/components/ui/Notice";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/ToastProvider";
import { useLiveData } from "@/context/LiveDataContext";
import { agTanisiYap, hazirlikSaatiniSifirla, taniMesaji, type AgTanisi } from "@/services/netDiag";
import { cihazaBaglan, eslesmeMesaji, KOD_MAX_UZUNLUK } from "@/services/pairing";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";

/** Kaydırıcı başvurusu — tür takma adı: metin kapısı (`test_shell_inner_scroll_gate`) açılı TS genel türünü JSX açılışı sanıyordu. */
type Kaydirici = ScrollView;
/** SHP-5: klavye açıldıktan sonra yerleşim değişmezse (dolgu gerekmedi / iOS) bekleyen kaydırmanın yedeği (ms). */
export const YEDEK_KAYDIRMA_MS = 400;
/** INC-E-16: rehber bağlantısız açık kaldıkça ağ tanısının yenilenme aralığı (bulut kaydı + sağlık yoklaması — dakikada bir hafif). */
export const TANI_YENILEME_MS = 60 * 1000;
import { Trans, useTranslation } from "react-i18next";

/**
 * CİHAZA BAĞLANMA REHBERİ (2026-08-13, sahip bildirimi).
 *
 * ARIZA: telefon ve cihaz AYNI AĞDA DEĞİLKEN bağlantı kurulamıyordu — bu beklenen bir
 * durum — ama kullanıcı ne olduğunu ve NE YAPACAĞINI öğrenemiyordu. Ekranda yalnız
 * "Cihaza bağlanılamıyor — dokunup yeniden bağlan" şeridi vardı ve dokunmak AYNI keşfi
 * tekrarlıyordu; farklı ağda o keşif cihazı bulamaz. Eşleştirme alanı vardı ama Ayarlar →
 * "Uzaktan Erişim Bağlantısı" içinde gömülüydü; bağlantı kuramamış bir kullanıcının oraya
 * kendiliğinden gitmesi beklenemez.
 *
 * ⚠️ İLK TASARIM YANLIŞTI ve saha bunu gösterdi (2026-08-13, ikinci bildirim). Şerit
 * "daha önce eşleşilmiş mi" diye `getStoredDeviceId()`e bakıyor, yalnız kimlik YOKSA rehberi
 * açıyordu. Ama `checkHealth` HER başarılı bağlantıda kimliği saklar (`discovery.ts`) — yani
 * aynı ağda bir kez bağlanmış HERKESTE kimlik vardır. Sonuç: güncel APK'da bile rehber hiç
 * açılmadı, kullanıcı eski metni görmeye devam etti.
 *
 * ÇÖZÜM: kullanıcının hangi durumda olduğunu TAHMİN ETME. Çevrimdışıyken tek bir kapı açılır
 * ve İKİ yolu da sunar: (a) "Yeniden Dene" — aynı ağdaki geçici kopma için, (b) kodun cihazda
 * nerede yazdığı + giriş alanı — farklı ağ için. Hangisinin geçerli olduğunu kullanıcı bilir.
 *
 * ⚠️ Bağlanma kararını KENDİ İÇİNDE vermez: `services/pairing.cihazaBaglan` çağrılır — Ayarlar
 * ekranıyla AYNI yol. Güvenlik değişmezleri (health + kimlik doğrulama, token takası) tek
 * yerde durur; ikinci bir kopya onların birinde eskimesi demekti.
 */
export function DevicePairingGuide({
  visible,
  onClose,
  neden,
}: {
  visible: boolean;
  onClose: () => void;
  /** LE1 (Y329): "eslesmemis" → cihaz bulundu ama bu telefon eşleştirilmemiş; giriş metni bunu ve eylemi söyler. */
  neden?: "eslesmemis" | "change"; // DA-57 "change": bağlıyken başka cihaza geçiş — "bulunamadı" / "yeniden dene" yok, yalnız kod
}) {
  const s = useDesignStyles(createStyles);
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { reconnect, wsConnected: gorunenBaglanti, gercekWsConnected } = useLiveData();
  const wsConnected = gercekWsConnected ?? gorunenBaglanti; // DA-37: tanıtımın örnek kartı "bağlı" sayılmaz
  const [kod, setKod] = useState("");
  const [baglaniyor, setBaglaniyor] = useState(false);
  // Kodun neden kabul edilmediği kutunun altında yazar (B1). Bildirim balonu kutuyu ve «Bağlan»ı örtüyor, bağlandıktan sonra da ekranda kalıyordu:
  // hata balonu dururken başarı iletisi gösterilmez.
  const [failure, setFailure] = useState("");
  const [tani, setTani] = useState<AgTanisi | null>(null);
  const [durdurmaYeri, setDurdurmaYeri] = useState(0);
  const closing = useClosingWindow(visible);
  const turn = useWindowTurn(visible, closing);
  // DA-51: uygulama kenardan kenara çizilir → sayfanın son iki satırı telefonun gezinme çubuğunun altında kalıyordu. Klavye açıkken çubuk zaten
  // klavyenin altındadır (sayfa klavyenin üstünde biter).
  const insets = useSafeAreaInsets();
  const bottomSpace = durdurmaYeri + (useKeyboardLift().open ? 0 : insets.bottom);
  // S-242.2 (saha 11-12 + tezgâh 15-12 TE-14 h, S23 Ultra / Android 16): klavye kod alanını ve "Cihaza Bağlan"ı ÖRTÜYORDU. Uygulama
  // edge-to-edge (`edgeToEdgeEnabled`, Android 11+): pencere — Modal'ınki dahil — klavyeyle DARALMAZ (`adjustResize` etkisiz) → sayfa
  // klavye kadar yukarı itilir (`KeyboardRoom`, bütün pencerelerle aynı) ve kod alanı odaklanınca / klavye açılınca gövde sona kaydırılır
  // (alan + düğme görünür).
  const kaydirRef = useRef<Kaydirici>(null);
  const kodOdakta = useRef(false);
  const bekleyenKaydirma = useRef(false);
  const sonaKaydir = () => kaydirRef.current?.scrollToEnd({ animated: true });
  // SHP-5 (sahip 21-12, S23 Ultra / Android 16 oturmuş kare `7_klavye_oturmus.png`): S-242.2'nin kaydırması YARIM kalıyordu — "Cihaza Bağlan"
  // klavyenin ALTINDA. KÖK: alt dolgu klavye olayından SONRA (setState ile) gelir; bizim
  // `keyboardDidShow` dinleyicimiz aynı olayda eşzamanlı koşup DARALMAMIŞ alana göre kaydırıyordu, dolgu gelince görünür alan alttan kısalıp
  // düğme klavyenin altında kalıyordu. Artık klavye olayı yalnız kaydırmayı BEKLETİR; kaydırma kaydırıcının yerleşimi bitince (`onLayout` —
  // dolgu onu daraltır) yapılır; yerleşim değişmezse (dolgu gerekmedi) yedek zamanlayıcı. Düğme de kod alanının hemen altında.
  const kaydiriciYerlesti = useCallback(() => {
    if (!bekleyenKaydirma.current) return;
    bekleyenKaydirma.current = false;
    kaydirRef.current?.scrollToEnd({ animated: true });
  }, []);
  useEffect(() => {
    if (!visible) return;
    let yedek: ReturnType<typeof setTimeout> | undefined;
    const abone = Keyboard.addListener("keyboardDidShow", () => {
      if (!kodOdakta.current) return;
      bekleyenKaydirma.current = true;
      clearTimeout(yedek);
      yedek = setTimeout(kaydiriciYerlesti, YEDEK_KAYDIRMA_MS);
    });
    return () => {
      abone.remove();
      clearTimeout(yedek);
      bekleyenKaydirma.current = false;
    };
  }, [visible, kaydiriciYerlesti]);
  // SHP-5: eşleştirilmemiş nedenle açıldıysa cihaz YANIT VERDİ — eksik olan KOD. "Aynı Wi-Fi'de misiniz? … kod gerekmez" kutusu ve
  // "farklı ağdaysanız" ayracı yanıltıcıydı ve kod alanını aşağı itiyordu → bu durumda yalnız kod girişi.
  const eslesmemis = neden === "eslesmemis";
  const changing = neden === "change";
  const [scanning, setScanning] = useState(false); // DA-58: karekod kamerası açık
  useEffect(() => { if (!visible) { setScanning(false); setFailure(""); } }, [visible]);
  // Hata satırı alttadır: yazarken belirince o da klavyenin üstünde görünsün.
  useEffect(() => {
    if (!failure) return undefined;
    const drawn = setTimeout(() => kaydirRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(drawn);
  }, [failure]);

  // ⚠️ Rehber AÇILDIĞINDA sebebi araştır (2026-08-14 saha bildirimi: modemde istemci izolasyonu
  // açıktı; ekran yalnız "cihaz bulunamadı" diyordu ve kullanıcının bunu bulma şansı yoktu).
  // Tanı ağ isteği yapar → yalnız görünürken ve bir kez; sonuç yoksa hiçbir şey gösterilmez.
  // `bagliydi`: bağlantı şu an kurulu mu (aşağıdaki bağlantı efekti yazar) — bağlı → kopuk GEÇİŞİNİ ayırt eder.
  const bagliydi = useRef(false);
  // INC-E-37 (2) (E-G5b-5b DG-2 / M3): bağlantı NESLİ — bağlantı efekti bağlıyken her koşuşunda artırır. Açılış tanısı başlarken nesli
  // yakalar; yanıt geldiğinde nesil değiştiyse (arada bağlantı kuruldu — sonra kopmuş olsa da) yanıt BAYATTIR. Eski koruma "yanıt geldiği AN
  // bağlı mı" bayrağıydı: tanı bağlan + kop sonrasına uzarsa bağlantı öncesi teşhis taze kopuş tanısını eziyordu.
  const baglantiNesli = useRef(0);
  useEffect(() => {
    // HU-242.2 (a) (LE2-2): "eşleştirilmemiş" nedeniyle açıldıysa cihaz YANIT VERDİ (401 / 403) — ağ tanısı ("cihaz çevrimdışı görünüyor",
    // bulut kaydının bayatlığından) yanlış yönlendirirdi: cihaz açık, eksik olan kod. Tanı yalnız bağlantı kurulamadığında.
    if (!visible || neden === "eslesmemis") return;
    let iptal = false;
    // Bağlıyken açılırsa bağlantı efekti (bağımlılıkları bunun üst kümesi, SONRA koşar) nesli hemen artırır → bağlıyken başlayan tanı da
    // yazılmaz (bağlıyken kutu zaten gizli; kopuşta tanıyı bağlantı efekti yeniden koşar).
    const nesil = baglantiNesli.current;
    agTanisiYap()
      // INC-E-34 (3) (E-G5b-5-2) + INC-E-37 (2): tanı yoldayken bağlantı kurulduysa yanıt BAYATTIR — yazılmaz (yoksa kopuşta eski "izolasyon" /
      // "hazırlanıyor" görünür ya da taze kopuş tanısının üstüne yazılırdı).
      .then((t) => { if (!iptal && nesil === baglantiNesli.current) setTani(t); })
      .catch(() => { /* tanı BAŞARISIZ olsa da rehber çalışır — sessiz geç */ });
    // ⚠️ Sıfırlama TEMİZLEMEDE: kapanışta eski teşhis silinmezse kullanıcı modemi düzeltip
    // rehberi yeniden açtığında BAYAT teşhisi görür (yeni tanı gelene kadar yanlış yönlendirme).
    return () => { iptal = true; setTani(null); };
  }, [visible, neden]);
  // INC-E-16 (INC-E-13'ün ters yönü): rehber TEK açılışta uzun süre açık kalırsa tanı yeniden koşmuyordu → "hazırlanıyor"un 5 dk sınırı o
  // açılışta hiç devreye girmez, tünel / uzaktan erişim arızasında ekran saatlerce "beklemek yeter" derdi. Görünür, bağlantısız ve kod
  // istenmiyorken TANI_YENILEME_MS'de bir yeniden koşar (sonuç GEÇ gelir → her atamada yeniden çizilir); bağlanınca durur.
  useEffect(() => {
    if (!visible || neden === "eslesmemis" || wsConnected) return;
    let iptal = false;
    const zaman = setInterval(() => {
      agTanisiYap()
        .then((t) => { if (!iptal) setTani(t); })
        .catch(() => { /* ilk tanıdaki gibi sessiz — önceki teşhis kalır */ });
    }, TANI_YENILEME_MS);
    return () => { iptal = true; clearInterval(zaman); };
  }, [visible, neden, wsConnected]);
  // INC-E-13: bağlantı KURULUNCA soğuk açılış bitmiştir → "hazırlanıyor" saati sıfırlanır (sonraki yanıtsızlık yeni bir açılıştır). Rehber
  // kabukta hep bağlıdır (yalnız görünürlüğü değişir) → kapalıyken de koşar; eskiden saat ilk gözlemde kalıp ikinci açılışta "bulunamadı" derdi.
  // INC-E-25 (8) (E-G5H-R3): bağlanınca eski teşhis de SİLİNİR; bağlantı sonra KOPARSA (görünür + kod istenmiyorken) tanı HEMEN yeniden
  // koşar — eskiden kutu bayat "izolasyon" / "hazırlanıyor"u geri getiriyor, yeni tanı ancak 60 sn sonra geliyordu. Yalnız bağlı → kopuk
  // GEÇİŞİNDE (açılış tanısı ilk efektte — çift çağrı yok).
  useEffect(() => {
    if (wsConnected) {
      bagliydi.current = true;
      baglantiNesli.current += 1;
      hazirlikSaatiniSifirla();
      setTani(null);
      if (!changing) setFailure("");
      return;
    }
    if (!bagliydi.current) return;
    bagliydi.current = false;
    if (!visible || neden === "eslesmemis") return;
    let iptal = false;
    agTanisiYap()
      .then((t) => { if (!iptal) setTani(t); })
      .catch(() => { /* ilk tanıdaki gibi sessiz */ });
    return () => { iptal = true; };
  }, [wsConnected, visible, neden, changing]);

  // INC-E-16 (E-G4b-PUI-2): tanı "neden bağlanamıyor"un kanıtıdır — bağlantı SONRADAN kurulunca bayattır; eskiden kutu "Cihaz
  // hazırlanıyor…" / izolasyon demeye devam ediyor, giriş metniyle çelişiyordu. Her çizimde yeniden hesaplanır (GEÇ GELEN VERİ).
  const taniKutusu = tani && !wsConnected ? taniMesaji(tani) : null;
  // INC-D-22: soğuk açılışta (cihaz açık, henüz yanıtsız) giriş "bulunamadı" DEMEZ — "Cihaz hazırlanıyor…". Tanı GEÇ gelir (ağ isteği) ve
  // bağlantı sonradan kurulabilir → her çizimde yeniden hesaplanır (bağlanınca iddia düşer).
  const hazirlaniyor = !eslesmemis && tani?.durum === "hazirlaniyor" && !wsConnected;

  const bagla = async (raw: string = kod) => {
    const girdi = raw.trim();
    if (!girdi) return;
    setBaglaniyor(true);
    setFailure("");
    try {
      const sonuc = await cihazaBaglan(girdi);
      if (sonuc.durum === "ok") {
        reconnect(); // yeni adresle WS'i hemen tazele
        showToast(eslesmeMesaji(sonuc), "success");
        setKod("");
        onClose();
      } else {
        // Y42: rehber çevrimdışıyken açılır → "önceki cihazda kaldı" yalnız bağlantı GERÇEKTEN varsa
        setFailure(eslesmeMesaji(sonuc, { oncekiCihazaBagli: wsConnected, ...(changing && { changingDevice: true }) }));
      }
    } finally {
      setBaglaniyor(false);
    }
  };

  return (
    <Modal visible={turn.visible} onDismiss={turn.onDismiss} transparent animationType="slide" onRequestClose={closing ? undefined : onBack(() => (scanning ? setScanning(false) : onClose()))}>
      <TapGuardLayer closing={closing}>
        <KeyboardRoom style={s.backdrop} testID="eslesme-rehberi-klavye">
          <View style={[s.sheet, { paddingBottom: bottomSpace }]}>
            <View style={s.header}>
              <Text style={s.title} accessibilityRole="header">{changing ? t("ayarlar.eslestirmeRehberi.baskaCihaz") : t("ayarlar.eslestirmeRehberi.baslik")}</Text>
              <CloseButton onPress={onClose} />
            </View>

            <ScrollView
              ref={kaydirRef}
              contentContainerStyle={s.body}
              keyboardShouldPersistTaps="handled"
              onLayout={kaydiriciYerlesti}
              testID="eslesme-rehberi-kaydirici"
            >
              <Text style={s.lead} testID="eslesme-rehberi-giris">
                {eslesmemis ? (
                  t("ayarlar.eslestirmeRehberi.eslesmemis")
                ) : changing ? (
                  t("ayarlar.eslestirmeRehberi.baskaCihazGiris")
                ) : hazirlaniyor ? (
                  t("ayarlar.eslestirmeRehberi.hazirlaniyor")
                ) : (
                  <Trans i18nKey="ayarlar.eslestirmeRehberi.bulunamadi" components={{ kalin: <Text style={s.bold} /> }} />
                )}
              </Text>

              {/* SEBEP KUTUSU — yalnız KANIT varken çıkar (bkz. services/netDiag). Tanı
                  "bilinmiyor" ise hiçbir şey gösterilmez: yanlış teşhis, teşhissizlikten kötüdür. */}
              {taniKutusu && <Notice tone="warn" title={taniKutusu.baslik} text={taniKutusu.metin} testID="tani-kutusu" />}

              {/* ⚠️ İKİ YOL DA BURADA. Şerit artık kullanıcının hangi durumda olduğunu TAHMİN
                  ETMİYOR (ilk tasarım "daha önce eşleşilmiş mi" diye bakıyordu ve o sinyal
                  yanlıştı — bkz. AppShell notu). Aynı ağdaki geçici kopma için "yeniden dene",
                  farklı ağ için kod girişi; kullanıcı hangisinin geçerli olduğunu kendisi bilir. */}
              {!eslesmemis && !changing && (
                <>
                  <View style={s.group} testID="eslesme-rehberi-ayni-wifi">
                    <Text style={s.step}>{t("ayarlar.eslestirmeRehberi.ayniWifi")}</Text>
                    <Text style={s.note}>{t("ayarlar.eslestirmeRehberi.gecici")}</Text>
                    <Button
                      label={t("ayarlar.eslestirmeRehberi.yenidenDene")}
                      variant="secondary"
                      size="lg"
                      block
                      onPress={() => {
                        reconnect();
                        onClose();
                      }}
                      icon={<RefreshCw />}
                    />
                  </View>
                  <Divider text={t("ayarlar.eslestirmeRehberi.farkliAg")} testID="eslesme-rehberi-ayirac" />
                </>
              )}

              <Text style={s.step}>{t("ayarlar.eslestirmeRehberi.ekranAciklama")}</Text>
              {/* Karekodu yalnız telefon uygulaması okur; tarayıcıda yalnız kod kutusu durur. */}
              {Platform.OS === "web" ? null : (
                <>
                  <PairingQrScanner open={scanning} onOpenChange={setScanning} disabled={baglaniyor}
                    onCode={(code) => { setKod(code); void bagla(code); }} />
                  <Divider text={t("ayarlar.eslestirmeRehberi.yaDaElle")} />
                </>
              )}
              {/* SHP-5: düğme kod kutusunun yanında / hemen altında (klavye itince kutuyla birlikte kalkar; ipucu sonra). */}
              <View style={s.connect}>
                <View style={s.field}>
                  <TextField
                    label={t("ayarlar.eslestirmeRehberi.kodGirin")}
                    value={kod}
                    onChangeText={(v) => { setKod(v.toUpperCase()); setFailure(""); }}
                    invalid={!!failure}
                    placeholder={t("ayarlar.eslestirmeRehberi.kodOrnek")}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={64}
                    accessibilityLabel={t("ayarlar.eslestirme.kod")}
                    onSubmitEditing={() => void bagla()}
                    returnKeyType="go"
                    onFocus={() => {
                      kodOdakta.current = true;
                      sonaKaydir();
                    }}
                    onBlur={() => {
                      kodOdakta.current = false;
                    }}
                    testID="eslesme-rehberi-kod"
                  />
                </View>
                <Button label={t("ayarlar.eslestirme.baglan")} onPress={() => void bagla()} loading={baglaniyor} disabled={!kod.trim()} />
              </View>
              {failure ? <Notice tone="danger" text={failure} live="assertive" testID="eslesme-rehberi-hata" /> : null}
              <Text style={s.note}>{t("ayarlar.eslestirmeRehberi.ayniWifiKodGerekmez")}</Text>
              {eslesmemis ? null : <Text style={s.note}>{t("ayarlar.eslestirmeRehberi.kimlikIpucu", { max: KOD_MAX_UZUNLUK })}</Text>}
            </ScrollView>
          </View>
        </KeyboardRoom>
      </TapGuardLayer>
      {/* DA-35: bu pencere sürüşte KAPANMAZ — bağlantı sürüş sırasında koptuğunda cihaza dönüş yolu burasıdır; durdurması kendi içinde. */}
      <ModalToast />
      <ModalEmergencyStop onHeight={setDurdurmaYeri} />
    </Modal>
  );
}

/** İki seçeneği ayıran yazılı çizgi. */
function Divider({ text, testID }: { text: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.divider} testID={testID}>
      <View style={s.rule} />
      <Text style={s.dividerText}>{text}</Text>
      <View style={s.rule} />
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: "flex-end", alignItems: "center" },
    sheet: {
      width: "100%",
      maxWidth: d.layout.dialog,
      maxHeight: "88%",
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderTopLeftRadius: radius.panel,
      borderTopRightRadius: radius.panel,
    },
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md, paddingTop: d.space.sm, paddingHorizontal: d.layout.pad },
    title: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "600" },
    body: { padding: d.layout.pad, gap: d.space.md },
    lead: { color: colors.textSecondary, fontSize: d.type.body, lineHeight: Math.round(d.type.body * 1.45) },
    bold: { color: colors.text, fontWeight: "600" },
    step: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    group: { gap: d.space.sm },
    divider: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    rule: { flex: 1, height: 1, backgroundColor: colors.line },
    dividerText: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    // Dar ekranda ya da büyük yazıda düğme kutunun altına iner.
    connect: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.sm },
    field: { flexGrow: 1, flexBasis: d.control.min * 4, minWidth: 0 },
  });

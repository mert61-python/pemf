// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Link2, MonitorSmartphone, RefreshCcw, ShieldAlert, Wifi, X } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { PairingQrScanner } from "@/components/domain/PairingQrScanner";
import { useToast } from "@/components/ui/ToastProvider";
import { useLiveData } from "@/context/LiveDataContext";
import { agTanisiYap, hazirlikSaatiniSifirla, taniMesaji, type AgTanisi } from "@/services/agTanisi";
import { cihazaBaglan, eslesmeMesaji, KOD_MAX_UZUNLUK } from "@/services/pairing";
import { colors, radius, rf, rs, spacing } from "@/theme/tokens";
import { KAV_BEHAVIOR_PENCERE, useKeyboard } from "@/hooks/useKeyboard";

/** Kaydırıcı başvurusu — tür takma adı: metin kapısı (`test_kabuk_ic_scrollview_kapisi`) açılı TS genel türünü JSX açılışı sanıyordu. */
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
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { reconnect, wsConnected: gorunenBaglanti, gercekWsConnected } = useLiveData();
  const wsConnected = gercekWsConnected ?? gorunenBaglanti; // DA-37: tanıtımın örnek kartı "bağlı" sayılmaz
  const [kod, setKod] = useState("");
  const [baglaniyor, setBaglaniyor] = useState(false);
  const [tani, setTani] = useState<AgTanisi | null>(null);
  const [durdurmaYeri, setDurdurmaYeri] = useState(0);
  // DA-51: uygulama kenardan kenara çizilir → sayfanın son iki satırı telefonun gezinme çubuğunun altında kalıyordu. Klavye açıkken çubuk zaten
  // klavyenin altındadır (sayfa klavyenin üstünde biter).
  const insets = useSafeAreaInsets();
  const bottomSpace = durdurmaYeri + (useKeyboard().acik ? 0 : insets.bottom);
  // S-242.2 (saha 11-12 + tezgâh 15-12 TE-14 h, S23 Ultra / Android 16): klavye kod alanını ve "Cihaza Bağlan"ı ÖRTÜYORDU. Uygulama
  // edge-to-edge (`edgeToEdgeEnabled`, Android 11+): pencere — Modal'ınki dahil — klavyeyle DARALMAZ (`adjustResize` etkisiz) → sayfa
  // klavye kadar yukarı itilir (KAV, normal ekranlarla aynı kural `KAV_BEHAVIOR_PENCERE`) ve kod alanı odaklanınca / klavye açılınca
  // gövde sona kaydırılır (alan + düğme görünür). Web'de KAV no-op.
  const kaydirRef = useRef<Kaydirici>(null);
  const kodOdakta = useRef(false);
  const bekleyenKaydirma = useRef(false);
  const sonaKaydir = () => kaydirRef.current?.scrollToEnd({ animated: true });
  // SHP-5 (sahip 21-12, S23 Ultra / Android 16 oturmuş kare `7_klavye_oturmus.png`): S-242.2'nin kaydırması YARIM kalıyordu — "Cihaza Bağlan"
  // klavyenin ALTINDA. KÖK: KeyboardAvoidingView alt dolgusunu klavye olayından SONRA (yükseklik ölçümü `await` + setState) uygular; bizim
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
  useEffect(() => { if (!visible) setScanning(false); }, [visible]);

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
  }, [wsConnected, visible, neden]);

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
    try {
      const sonuc = await cihazaBaglan(girdi);
      if (sonuc.durum === "ok") {
        reconnect(); // yeni adresle WS'i hemen tazele
        showToast(eslesmeMesaji(sonuc), "success");
        setKod("");
        onClose();
      } else {
        // Y42: rehber çevrimdışıyken açılır → "önceki cihazda kaldı" yalnız bağlantı GERÇEKTEN varsa
        showToast(eslesmeMesaji(sonuc, { oncekiCihazaBagli: wsConnected, ...(changing && { changingDevice: true }) }), "error");
      }
    } finally {
      setBaglaniyor(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => (scanning ? setScanning(false) : onClose())}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={KAV_BEHAVIOR_PENCERE} testID="eslesme-rehberi-klavye">
        <View style={[styles.sheet, { paddingBottom: bottomSpace }]}>
          <View style={styles.header}>
            <Link2 size={20} color={colors.primary} />
            <Text style={styles.title}>{changing ? t("ayarlar.eslestirmeRehberi.baskaCihaz") : t("ayarlar.eslestirmeRehberi.baslik")}</Text>
            <Pressable
              onPress={onClose}
              style={styles.close}
              accessibilityRole="button"
              accessibilityLabel={t("ortak.kapat")}
              hitSlop={10}
            >
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            ref={kaydirRef}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            onLayout={kaydiriciYerlesti}
            testID="eslesme-rehberi-kaydirici"
          >
            <Text style={styles.lead} testID="eslesme-rehberi-giris">
              {eslesmemis ? (
                t("ayarlar.eslestirmeRehberi.eslesmemis")
              ) : changing ? (
                t("ayarlar.eslestirmeRehberi.baskaCihazGiris")
              ) : hazirlaniyor ? (
                t("ayarlar.eslestirmeRehberi.hazirlaniyor")
              ) : (
                <Trans i18nKey="ayarlar.eslestirmeRehberi.bulunamadi" components={{ kalin: <Text style={styles.bold} /> }} />
              )}
            </Text>

            {/* SEBEP KUTUSU — yalnız KANIT varken çıkar (bkz. services/agTanisi). Tanı
                "bilinmiyor" ise hiçbir şey gösterilmez: yanlış teşhis, teşhissizlikten kötüdür. */}
            {taniKutusu && (
              <View style={styles.tani} testID="tani-kutusu">
                <ShieldAlert size={16} color={colors.warning} />
                <View style={styles.taniIcerik}>
                  <Text style={styles.taniBaslik}>{taniKutusu.baslik}</Text>
                  <Text style={styles.taniMetin}>{taniKutusu.metin}</Text>
                </View>
              </View>
            )}

            {/* ⚠️ İKİ YOL DA BURADA. Şerit artık kullanıcının hangi durumda olduğunu TAHMİN
                ETMİYOR (ilk tasarım "daha önce eşleşilmiş mi" diye bakıyordu ve o sinyal
                yanlıştı — bkz. AppShell notu). Aynı ağdaki geçici kopma için "yeniden dene",
                farklı ağ için kod girişi; kullanıcı hangisinin geçerli olduğunu kendisi bilir. */}
            {!eslesmemis && !changing && (
              <>
                <View style={styles.hizli} testID="eslesme-rehberi-ayni-wifi">
                  <Text style={styles.hizliBaslik}>{t("ayarlar.eslestirmeRehberi.ayniWifi")}</Text>
                  <Text style={styles.hizliMetin}>
                    {t("ayarlar.eslestirmeRehberi.gecici")}
                  </Text>
                  <Button
                    label={t("ayarlar.eslestirmeRehberi.yenidenDene")}
                    variant="secondary"
                    onPress={() => {
                      reconnect();
                      onClose();
                    }}
                    icon={<RefreshCcw size={16} color={colors.primary} />}
                  />
                </View>

                <View style={styles.ayirac} testID="eslesme-rehberi-ayirac">
                  <View style={styles.ayiracCizgi} />
                  <Text style={styles.ayiracMetin}>{t("ayarlar.eslestirmeRehberi.farkliAg")}</Text>
                  <View style={styles.ayiracCizgi} />
                </View>
              </>
            )}

            <View style={styles.adim}>
              <View style={styles.adimNo}>
                <Text style={styles.adimNoText}>1</Text>
              </View>
              <View style={styles.adimIcerik}>
                <Text style={styles.adimBaslik}>{t("ayarlar.eslestirmeRehberi.ekranaBakin")}</Text>
                <Text style={styles.adimMetin}>
                  <Trans i18nKey="ayarlar.eslestirmeRehberi.ekranAciklama" components={{ kalin: <Text style={styles.bold} /> }} />
                </Text>
              </View>
            </View>

            <View style={styles.adim}>
              <View style={styles.adimNo}>
                <Text style={styles.adimNoText}>2</Text>
              </View>
              <View style={styles.adimIcerik}>
                <Text style={styles.adimBaslik}>{t("ayarlar.eslestirmeRehberi.kodGirin")}</Text>
                <PairingQrScanner open={scanning} onOpenChange={setScanning} disabled={baglaniyor}
                  onCode={(code) => { setKod(code); void bagla(code); }} />
                <TextInput
                  value={kod}
                  onChangeText={(t) => setKod(t.toUpperCase())}
                  placeholder={t("ayarlar.eslestirmeRehberi.kodOrnek")}
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={64}
                  style={styles.input}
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
                {/* SHP-5: düğme kod alanının HEMEN altında (klavye itince alanla birlikte kalkar; ipucu düğmeden sonra). */}
                <Button
                  label={baglaniyor ? t("ayarlar.eslestirmeRehberi.baglaniyor") : t("ayarlar.eslestirme.baglan")}
                  onPress={() => void bagla()}
                  disabled={baglaniyor || !kod.trim()}
                  icon={baglaniyor ? <ActivityIndicator size="small" color={colors.white} /> : <Link2 size={16} color={colors.white} />}
                />
                <Text style={styles.ipucu}>
                  {t("ayarlar.eslestirmeRehberi.kimlikIpucu", { max: KOD_MAX_UZUNLUK })}
                </Text>
              </View>
            </View>

            <View style={styles.altBilgi}>
              <Wifi size={14} color={colors.textMuted} />
              <Text style={styles.altBilgiText}>
                {t("ayarlar.eslestirmeRehberi.ayniWifiKodGerekmez")}
              </Text>
            </View>
            <View style={styles.altBilgi}>
              <MonitorSmartphone size={14} color={colors.textMuted} />
              <Text style={styles.altBilgiText}>
                {t("ayarlar.eslestirmeRehberi.birKezEslesme")}
              </Text>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      {/* DA-35: bu pencere sürüşte KAPANMAZ — bağlantı sürüş sırasında koptuğunda cihaza dönüş yolu burasıdır; durdurması kendi içinde. */}
      <ModalEmergencyStop onHeight={setDurdurmaYeri} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: "88%",
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { flex: 1, color: colors.text, fontSize: rf(18), fontWeight: "800" },
  close: { padding: rs(4) },
  body: { padding: spacing.lg, gap: spacing.md },
  lead: { color: colors.textMuted, fontSize: rf(14), lineHeight: rf(21) },
  bold: { color: colors.text, fontWeight: "800" },
  adim: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  adimNo: {
    width: rs(26),
    height: rs(26),
    borderRadius: rs(13),
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  adimNoText: { color: colors.primary, fontWeight: "800", fontSize: rf(13) },
  adimIcerik: { flex: 1, gap: spacing.xs },
  adimBaslik: { color: colors.text, fontSize: rf(15), fontWeight: "700" },
  adimMetin: { color: colors.textMuted, fontSize: rf(13), lineHeight: rf(20) },
  input: {
    marginTop: spacing.xs,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: rs(12),
    fontSize: rf(18),
    letterSpacing: rs(2),
  },
  ipucu: { color: colors.textMuted, fontSize: rf(11) },
  tani: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  taniIcerik: { flex: 1, gap: spacing.xs },
  taniBaslik: { color: colors.text, fontSize: rf(14), fontWeight: "800" },
  taniMetin: { color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
  hizli: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  hizliBaslik: { color: colors.text, fontSize: rf(14), fontWeight: "700" },
  hizliMetin: { color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
  ayirac: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  ayiracCizgi: { flex: 1, height: 1, backgroundColor: colors.border },
  ayiracMetin: { color: colors.textSubtle, fontSize: rf(11) },
  altBilgi: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  altBilgiText: { flex: 1, color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
});

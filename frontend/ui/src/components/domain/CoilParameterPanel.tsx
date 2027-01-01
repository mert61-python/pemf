// Author: mertaygn, cglrgrkn
/**
 * CoilParameterPanel — bobin tablosunun bir satırı (tasarım s. 24, 25, 144): seçim kutusu, durum, değer kutuları, Başlat ve Durdur.
 *
 * Yerleşim (`layout`) davranışı değiştirmez: "columns" bilgisayarda tek satır (başlıklar `CoilColumnsHeader`da), "stacked" dar pencerede
 * kutular alt satırda, "compact" telefonda değerler tek yazı ("100 Hz · 20 dk"), dokununca kutular açılır. Durdur her yerleşimde görünür.
 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useState, useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronDown, ChevronUp, CircleAlert, Play, RefreshCw, TriangleAlert } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { StopSquare } from "@/components/ui/StopSquare";
import { TextField } from "@/components/ui/TextField";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import { screenJustChanged, withinTapGuard } from "@/hooks/useTapGuard";
import { useUntouchedValues } from "@/hooks/useUntouchedValues";
import { ondalikMetni } from "@/i18n/lang";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";
import { apiPost } from "@/services/apiClient";
import { eslesmeRehberiniAc } from "@/services/pairingState";
import { clampTherapyParams } from "@/services/therapyLimits";
import { clockText } from "@/utils/clockText";
import { decimalText, frequencyRangeNotice, readNumber, sessionMinutes } from "@/utils/driveInputs";
import { measureText } from "@/utils/measureText";
import type { CoilDeviceAck } from "@/types/domain";
import { useTranslation } from "react-i18next";

// Bobin yüzey sıcaklığı UYARI eşiği (°C) — üstünde YALNIZ görsel uyarı.
// ⚠️ SAHİP KARARI A-47 + Y2 (2026-09-29): 48 °C'de otomatik durdurma/engelleme KALDIRILDI; hiçbir
// katmanda (firmware, backend, istemci) termal kesme yok (bobin 1–7; 8266'nın kendi 100 °C kesmesi
// firmware'de kalır, Y40). Eskiden bu eşiğin üstünde panel kendiliğinden STOP gönderiyordu.
// Geri eklenecekse sahip kararıyla ("istersek sonradan ekleriz"). Kapı:
// __tests__/CoilTempAlert.A47.test.tsx.
const SICAKLIK_UYARI_ESIGI_C = 48;

interface Props {
  coilId: number;
  connected: boolean;
  /** INC-A-20: uygulama–cihaz bağlantısı yok (kart `connected=false` alır) — bant "Cihaza bağlantı yok" der, "Bobin bağlı değil" DEMEZ. */
  cihazBaglantisiYok?: boolean;
  /** DA-13: bağlantı yok çünkü bu telefon / tarayıcı eşleştirilmemiş → neden + eşleştirme rehberini açan satır ("cihaz açık mı" yanıltırdı). */
  eslesmemis?: boolean;
  running: boolean;
  objectTemp: number;
  /** GERÇEKTEN ölçülmüş alan adları; yoksa ilgili okuma kısa çizgi (—) gösterilir. */
  measuredFields?: string[];
  frequencyHz: number;
  dutyCycle: number;
  /** Y69: kartın UYGULADIĞI duty (%, ACK `E=`); null/undefined = bildirilmedi ("-"), 0 = sürülmüyor. */
  dutyEtkin?: number | null;
  /** Bobinin kendi süresinin bitmesine kalan sn (`CoilStatus.remainingSec`); yoksa kalan süre çizilmez. */
  remainingSec?: number | null;
  magneticMt: number;
  currentA: number;
  defaultFreq?: number;
  defaultDuty?: number;
  defaultPhase?: number;
  defaultDuration?: number;
  disabled?: boolean;
  stm32Driven?: boolean;    // Bu bobin STM32 üzerinden mi çalışıyor?
  stmConnected?: boolean;   // STM32 USB bağlı mı?
  /** Son START komutunun CİHAZ onayı (ESP `coil_ack`); commandId ile HTTP yanıtındaki command_id eşleşir. */
  deviceAck?: CoilDeviceAck;
  /** CH4 · Y154: akım sensörü açık mı (backend bayrağı, `akimOlcumuAcik(snapshot)`). Kapalıyken "A" okuması ÇİZİLMEZ. */
  akimOlcumu?: boolean;
  /** KT1 (Y395): kartın bildirdiği faz (°, STM ACK `P=` → canlı durum `phase`); bildirilmediyse "-". */
  fazDerece?: number | null;
  /** KT1 (Y395): girişlerdeki frekans / duty / faz METNİ her değişimde üst ekrana bildirilir — toplu "Başlat" her bobini
   *  bu değerlerle sürer (eskiden panelleri hiç okumuyordu: sahip "0 faz ve 50 duty ile çalışıyor"). */
  onDegerler?: (coilId: number, degerler: BobinPanelDegerleri) => void;
  /** DA-25 (INC-D-83 GUV-3): bu kartın Başlat isteği yola çıktı / döndü — canlı durum henüz "çalışıyor" demezken üst ekran izin kartını gizler. */
  onBaslatmaUcusta?: (coilId: number, ucusta: boolean) => void;
  /** KT1b (Y402): `disabled` olsa da (seans sürerken) GİRİŞLER düzenlenebilir — "Bobin Ayarlarıyla Başlat" seansında
   *  "Parametreleri Uygula" kartları okur. Kartın KENDİ Başlat / Güncelle düğmesi `disabled` ile kilitli KALIR. */
  girisAcik?: boolean;
  /** TE-14 (f) (tezgâh 15-12): seans yüzünden kilitli kartta NEDEN + ne yapılacağı (üst ekran seansın kaynağına göre verir). Yalnız
   *  kilit seanstan geliyorsa çizilir; bağlantı kilidinin kendi iletisi var. Durdur düğmesi hiçbir zaman kilitlenmez. */
  kilitNedeni?: string;
  /** 2.4.5 #9: cihaz kilitli (ACİL DURDUR mandalı) — Başlat kapalı, nedeni ve yapılacağı. Durdur hiçbir zaman kilitlenmez. */
  latchReason?: string;
  layout?: CoilRowLayout;
  /** Duty ve faz kutuları görünür mü ("Gelişmiş")? Kapalıyken üst satırdan farklı bir duty / faz satırda YAZAR: görünmeyen değerle sürüş olmaz. */
  showAdvanced?: boolean;
  /** Bobin seansa seçili mi; `onToggleSelected` yoksa numara yalnız yazıdır. */
  selected?: boolean;
  onToggleSelected?: (coilId: number) => void;
  selectLabel?: string;
  /** Bağlantı yokluğunun nedeni bu satırda yazsın mı? Tablo aynı nedeni yedi kez yazmaz, yalnız ilk satırda. */
  connectionNote?: boolean;
  /** ACİL DURDUR'un durdurduğu doğrulanmadı: çalışmıyor görünen bobin "Hazır" değil "Doğrulanamadı" yazar (GK6 YENİ-A19). */
  stopUnconfirmed?: boolean;
  /** Durdurma gönderildi, kartın yanıtı bekleniyor (`useStopProofWait`): bobin henüz "Hazır" değil "Durduruluyor…" yazar. */
  stopPending?: boolean;
  /** Y469 (istem 110 R1): kart KURULURKEN son bilinen giriş metinlerini verir (Kontrol belleği) — hasta seçimi / rota dönüşünde
   *  kart yeniden kurulsa da operatörün girdiği değerler silinmez. Yalnız başlangıç durumunda okunur; yoksa toplu satır değeri. */
  baslangicAl?: (coilId: number) => BobinPanelDegerleri | undefined;
  /** Y844: kartın kendi Başlat'ı seans açmaz ama sürüş Geçmiş'e yazılır. Verilmezse gövde değişmez, yazı çıkmaz. */
  record?: CoilRecord;
}

/** Seans açmadan sürülen bobin kime sürülüyor. */
export interface CoilRecord {
  /** Başlatma isteğine eklenen alanlar; null = hasta seçilmedi, sürüş kayda yazılmaz. */
  fields: { patient_id: string; patient_name: string; operator_name: string; operator_email: string } | null;
  /** Kayda yazılmayan sürüş başlayınca kartta çıkan yazı. */
  missingText: string;
}

/** KT1: bobin panelinin giriş metinleri (ayrıştırma / doğrulama başlatan ekranda — boş alan toplu değere düşer). */
export interface BobinPanelDegerleri {
  freq: string;
  duty: string;
  phase: string;
  /** KT1b (Y402): kartın SÜRE alanı (dk) — "Bobin Ayarlarıyla Başlat" bobini bu süre dolunca durdurur. */
  duration: string;
}

export type CoilRowLayout = "columns" | "stacked" | "compact";

export function CoilParameterPanel({
  coilId,
  connected,
  cihazBaglantisiYok = false,
  eslesmemis = false,
  running,
  objectTemp,
  measuredFields,
  frequencyHz,
  dutyCycle,
  dutyEtkin,
  remainingSec,
  magneticMt,
  currentA,
  defaultFreq = 50,
  defaultDuty = 25,
  defaultPhase = 0,
  defaultDuration = 0,
  disabled = false,
  stm32Driven = false,
  stmConnected = false,
  deviceAck,
  akimOlcumu = false,
  fazDerece,
  onDegerler,
  onBaslatmaUcusta,
  girisAcik = false,
  kilitNedeni,
  latchReason,
  layout = "stacked",
  showAdvanced = true,
  selected = false,
  onToggleSelected,
  selectLabel,
  connectionNote = true,
  stopUnconfirmed = false,
  stopPending = false,
  baslangicAl,
  record,
}: Props) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const [expanded, setExpanded] = useState(false);
  const [freq, setFreq] = useState(() => baslangicAl?.(coilId)?.freq ?? String(defaultFreq));
  const [duty, setDuty] = useState(() => baslangicAl?.(coilId)?.duty ?? String(defaultDuty));
  const [duration, setDuration] = useState(() => baslangicAl?.(coilId)?.duration ?? String(defaultDuration));
  const [phase, setPhase] = useState(() => baslangicAl?.(coilId)?.phase ?? String(defaultPhase));

  // ══════════════════════════════════════════════════════════════════════════
  // ⚠️ SAHA ARIZASI 2026-09-11 — "TOPLU UYGULAMA" DEĞERLERİ PANELLERE GEÇMİYORDU
  // ══════════════════════════════════════════════════════════════════════════
  // Sahip: "76 Hz, %50 duty, 30 dk ile başlattım, başlatınca kutu değerleri
  // default'a dönüyor (100 Hz, %25, 20 dk)."
  //
  // KÖK NEDEN: yukarıdaki `useState(String(defaultFreq))` başlangıç değerini YALNIZ
  // İLK MOUNT'ta okur. Operatör "Toplu Uygulama" alanlarını değiştirince prop güncelleniyor
  // ama panel state'i İLK değerde (ekran açıldığındaki 100/25/0/20) donup kalıyordu.
  //
  // ⚠️ BU KOZMETİK DEĞİL, DOZ HATASI: toplu başlatma master değerlerini doğru gönderiyor,
  // ama operatör panelde başka bir sayı GÖRÜYOR ve o panelin kendi "Başlat"ına basarsa
  // bobin GÖRDÜĞÜ değerle değil, donmuş eski değerle sürülür.
  //
  // ÇÖZÜM: master değeri DEĞİŞTİĞİNDE paneli takip ettir. Alan başına "en son görülen
  // master" ref'i tutulur; yalnız o alanın master'ı değiştiğinde üzerine yazılır.
  // Böylece tek bir bobine özel değer girildiğinde (ör. bobin 3 = 200 Hz) master'ın
  // DEĞİŞMEYEN alanları o bobini bozmaz — yalnız gerçekten değişen alan güncellenir.
  const sonMaster = useRef({
    freq: defaultFreq,
    duty: defaultDuty,
    phase: defaultPhase,
    duration: defaultDuration,
  });
  useEffect(() => {
    const son = sonMaster.current;
    if (defaultFreq !== son.freq) { son.freq = defaultFreq; setFreq(String(defaultFreq)); }
    if (defaultDuty !== son.duty) { son.duty = defaultDuty; setDuty(String(defaultDuty)); }
    if (defaultPhase !== son.phase) { son.phase = defaultPhase; setPhase(String(defaultPhase)); }
    if (defaultDuration !== son.duration) { son.duration = defaultDuration; setDuration(String(defaultDuration)); }
  }, [defaultFreq, defaultDuty, defaultPhase, defaultDuration]);

  // KT1 (Y395): girişler (elle ya da toplu senkronla) değişince üst ekrana bildir — toplu "Başlat" bu değerleri okur.
  useEffect(() => {
    onDegerler?.(coilId, { freq, duty, phase, duration });
  }, [coilId, freq, duty, phase, duration, onDegerler]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Y844: süren sürüş hasta seçilmeden başladı → kayda yazılmıyor. */
  const [unrecorded, setUnrecorded] = useState(false);
  // Cihaz onayı beklenen START'ın command_id'si (saha 2026-09-08: "butona dokundum, PWM başladı mı?").
  // Saat karşılaştırması DEĞİL, command_id eşleşmesi: tablet/backend saat kayması sonucu etkilemez.
  const [bekleyenKomut, setBekleyenKomut] = useState<string | null>(null);
  // ⚠️ D1.82 · İG-6.8 · Y47: Durdur, kendi START isteği askıdayken de basılabilir. Elle tekil yolda START'ın niyeti ile
  // sürüşü arasında nesil denetimi yok (1-C bilinçli kapsam): istek backend'e STOP'tan SONRA ulaşırsa bobin yeniden
  // başlar → START yanıtından sonra STOP YİNELENİR (idempotent; gönderim yalnız artar, Ö.4-Y8). Ref: aynı render'da da görülsün.
  const startUcustaRef = useRef(false);
  const startSonrasiDurdurRef = useRef(false);

  // BG78: olmaz süre (eksi, boş, ondalık) bobini başlatmaz, nedeni kutunun altında. "0" AYRI: süresiz sürüş, basınca açıkça uyarılır.
  const sureDk = readNumber(duration, NaN) === 0 ? 0 : sessionMinutes(duration);

  /** Durdurulan kartın "Durdur"u yerini "Başlat"a bırakır → çift basışın ikincisi bobini yeniden sürmesin (BG92). */
  const stoppedAt = useRef(-Infinity);
  const wasRunning = useRef(running);
  useLayoutEffect(() => {
    if (wasRunning.current && !running) {
      stoppedAt.current = Date.now();
      setUnrecorded(false);
    }
    wasRunning.current = running;
  }, [running]);

  // Satırın «Uygula»sı da bütün kutuları gönderir (T3-1): yazılmayan değer değişecekse sorulur.
  const { confirm: confirmUntouched, applied } = useUntouchedValues(
    () => ({ bulk: { freq, duty, phase, duration }, cards: {} }), [{ id: coilId, running, frequencyHz, dutyCycle, phase: fazDerece ?? undefined }], running,
  );

  const sendCommand = useCallback(async (start: boolean): Promise<boolean> => {
    // Yalnız DURAN bobini başlatan basış; durdurma ve çalışan bobinde "Uygula" beklemez.
    if (start && !running && (screenJustChanged() || withinTapGuard(stoppedAt.current))) return false;
    const okunan = { freq: readNumber(freq, defaultFreq), duty: readNumber(duty, defaultDuty), phase: readNumber(phase, defaultPhase) };
    if (start) {
      const bozuk = okunan.freq === null ? { raw: freq, key: t("kontrol.panel.frekansHz") }
        : okunan.duty === null ? { raw: duty, key: t("kontrol.panel.dutyYuzde") }
          : okunan.phase === null ? { raw: phase, key: t("kontrol.panel.fazDerece") } : null;
      const neden = bozuk ? t("kontrol.ekran.gecersizDegerGovde", { ...bozuk, raw: decimalText(bozuk.raw) })
        : sureDk === null ? t("kontrol.ekran.sureOlmaz")
          : !running && okunan.duty! <= 0 && okunan.freq !== 0 ? t("kontrol.panel.dutySifir") : null; // BG87
      if (neden !== null) {
        setError(`${neden} ${running ? t("kontrol.ekran.degisiklikUygulanmadi") : t("kontrol.panel.bobinBaslamadi")}`);
        setExpanded(true); // telefonda düzeltilecek kutu kapalı satırda kalmasın
        return false;
      }
      if (running) {
        const c = clampTherapyParams({ freq: okunan.freq!, duty: okunan.duty!, phase: okunan.phase!, duration: sureDk! }).values;
        if (!(await confirmUntouched([{ coilId, frequency: c.freq, duty: c.duty, phase: c.phase, durationMinutes: c.duration }]))) return false;
      }
    }
    if (start) {
      startUcustaRef.current = true;
      startSonrasiDurdurRef.current = false;
      onBaslatmaUcusta?.(coilId, true);
    } else if (startUcustaRef.current) {
      startSonrasiDurdurRef.current = true;
    }
    setLoading(true);
    setError(null);
    try {
      // NaN-guard (|| DEĞİL): kullanıcı bilerek 0 yazarsa (bobini parkla) 0 KORUNSUN — eskiden
      // `parseFloat("0") || defaultFreq` 0'ı falsy sayıp default'a döndürüp bobini süründürüyordu.
      // Arka uç 0 Hz BAŞLATMAYI o bobin için DURDURMA olarak işler (A-05, D1.53; yanıtta `sifirHzDurdurma`).
      let f = okunan.freq ?? defaultFreq;
      let dc = okunan.duty ?? defaultDuty;
      let ph = okunan.phase ?? defaultPhase;
      // Durdurmada kutudaki değer ne olursa olsun komut GİDER (olmaz süre yalnız başlatmayı durdurur, yukarıda).
      let durMin = sureDk ?? defaultDuration;
      if (start) {
        // Güvenlik: yalnızca BAŞLAT'ta sınır uygula (stop meşru biçimde 0 olabilir).
        const c = clampTherapyParams({ freq: f, duty: dc, phase: ph, duration: durMin });
        f = c.values.freq; dc = c.values.duty; ph = c.values.phase; durMin = c.values.duration;
        const warns = [...c.warnings];
        const aralik = frequencyRangeNotice(f, coilId);
        if (aralik) warns.push(aralik);
        if (dc <= 0 && f !== 0) warns.push(t("kontrol.panel.dutySifir"));
        // Süre 0/süresiz: operatör süre girmediğini BİLMELİ — sessiz süresiz-seans olmasın.
        // ⚠️ DENETİM 2026-08-17 — ESKİ METİN DAYANAKSIZDI. Burada "donanım watchdog'u DURATION_MAX'a
        // kaplar (kontrolsüz kalmaz)" yazıyordu ve kullanıcıya "bobin donanım üst-sınırına kadar
        // çalışır" deniyordu. İki açıdan yanlıştı: (1) `DURATION_MAX_MINUTES` (9999 dk ≈ 6,9 gün)
        // klinik bir sınır değil, STM32 PROTOKOL sabitidir — gerçek klinik kapak 120 dk;
        // (2) bu panel ESP bobinlerini (6-8) de sürüyor ve o taraftaki "donanım üst-sınırı"
        // iddiasının dayanağı bu depoda YOK (ESP firmware'i burada değil, bkz. firmware/README).
        // Gerçek kapağı SUNUCU uygular: `_esp_duration_seconds` (ESP) + `HardwareController` (STM).
        // Yanlış güvence, korumasızlıktan tehlikelidir → metin artık nereye dayandığını söylüyor.
        // Kilit: `__tests__/CoilDurationHonesty.test.tsx`.
        if (durMin <= 0) warns.push(t("kontrol.panel.sureGirilmedi"));
        if (warns.length) setError(warns.join(" "));
      }
      // YÜKSEK fix: apiPost ağ-hatası/non-2xx'te THROW ETMEZ (fallback=null döner) → dönüşü DOĞRULA.
      // Eskiden yanıt kontrol edilmeden "başarılı" sayılıyordu → STOP sessizce düşse bile kullanıcı
      // bobinin durduğunu sanıyordu (bobin ÇALIŞMAYA DEVAM). null/status:error → açık uyarı ver.
      // ⚠️ D3I çapraz (C2) · Ö.4-Y8: DURDUR düz-HTTP kapısına BAĞLANMAZ (`durdurma: true`, yalnız start:false gövdeyle — AST kapısı
      // `estop.Y8.plainHttp.D3I.test.tsx`); BAŞLAT kapıda KALIR. Eskiden ikisi tek çağrıydı → genel http'de Durdur HİÇ gitmiyordu.
      const govde = { freq: f, duty: dc, phase: ph, duration: durMin * 60 };
      type KomutYaniti = { status?: string; command_id?: string; mesaj?: string } | null;
      const res = start
        ? await apiPost<KomutYaniti>(`/coil/${coilId}/control`, { ...govde, start: true, ...record?.fields }, null)
        : await apiPost<KomutYaniti>(`/coil/${coilId}/control`, { ...govde, start: false }, null, { durdurma: true });
      if (start) {
        startUcustaRef.current = false;
        if (startSonrasiDurdurRef.current) {
          // D1.82: START uçuştayken operatör DURDUR'a bastı → yanıt ne olursa olsun STOP yinelenir; son söz durdurmanın.
          startSonrasiDurdurRef.current = false;
          const dur = await apiPost<{ status?: string } | null>(`/coil/${coilId}/control`, {
            freq: 0, duty: 0, phase: 0, duration: 0, start: false,
          }, null, { durdurma: true });
          setBekleyenKomut(null);
          if (!dur || dur.status !== "success") {
            setError(t("kontrol.panel.durdurmaOnaylanamadi"));
          }
          return false;
        }
      }
      // Denetim 2. tur [1.1] (2026-08-20): teyit yalnız AÇIK "success". Backend broker'a
      // ulaşamayınca HTTP 200 + {status:"mqtt_unavailable"} döner; eski yüklem (`!== "error"`)
      // onu teyit sayıyordu → durdurma komutu hiç ulaşmamışken "durduruldu" deniyordu (sahte güvence,
      // korumasızlıktan tehlikeli; o zamanki en ağır yüzey A-47 ile kaldırılan 48 °C otomatik
      // durdurmasıydı). Kilit: __tests__/coilStopAsk.test.tsx.
      const ok = !!res && res.status === "success";
      if (ok && start) applied();
      // Süren bobine gelen yeni değer yazıyı açmaz: sürüşü başka ekran, hastası seçiliyken başlatmış olabilir (sunucu o kayda yazar).
      if (ok) setUnrecorded((vardi) => start && f !== 0 && !record?.fields && (vardi || !running));
      // ESP bobini: broker aldı (PUBACK) ≠ cihaz uyguladı. Yanıttaki command_id ile `coil_ack` eşlenir;
      // eski backend command_id vermezse bekleme durumu hiç açılmaz (sessiz geriye-uyum). STM bobinleri
      // ack yayınlamaz → onlarda bekleme YOK.
      setBekleyenKomut(start && ok && !stm32Driven && typeof res?.command_id === "string" ? res.command_id : null);
      if (!ok) {
        // TD6 · K3 (tezgâh Oturum 13): kart duty'yi REDDETTİYSE backend nedeni ve eylemi `mesaj`la verir ("Bobin 1 çift yönlü
        // kipte en fazla %50 çalışabilir; %80 kabul edilmedi. …"); eskiden API "success" dönüyor, bobin sessizce başlamıyordu.
        setError(start
          ? (typeof res?.mesaj === "string" && res.mesaj.trim()
            ? res.mesaj
            : t("kontrol.panel.komutOnaylanamadi"))
          : t("kontrol.panel.durdurmaOnaylanamadi"));
      }
      return ok;
    } catch {
      setError(t("kontrol.panel.komutGonderilemedi"));
      return false;
    } finally {
      if (start) {
        startUcustaRef.current = false;
        onBaslatmaUcusta?.(coilId, false);
      }
      setLoading(false);
    }
  }, [coilId, freq, duty, phase, sureDk, running, defaultFreq, defaultDuty, defaultPhase, defaultDuration, onBaslatmaUcusta, record, t, confirmUntouched, applied]);

  /** Bu alan GERÇEKTEN ölçülüyor mu? (bkz. readings bloğundaki gerekçe) */
  const olcum = useCallback(
    (alan: string) => Array.isArray(measuredFields) && measuredFields.includes(alan),
    [measuredFields]
  );

  // A-47: 48 °C üstü YALNIZ görsel uyarı — istek GÖNDERİLMEZ, seans engellenmez/durdurulmaz.
  // Yalnız GERÇEKTEN ölçülen (taze) sıcaklıkta: susan sensörün donmuş değeri backend'de
  // `measuredFields`ten düşer (D1.67) → ne sayı ne uyarı (Y6: '—').
  const sicaklikUyarisi = olcum("objectTemp") && objectTemp > SICAKLIK_UYARI_ESIGI_C;

  const baglantiKilidi = !connected || (stm32Driven && !stmConnected);
  const isDisabled = disabled || baglantiKilidi;
  /** "Toplu Başlat" seansı: bu satırın değerleri KULLANILMAZ → kutu yerine kartın bildirdiği değerler yazar, tekil Başlat çizilmez. */
  const usesBulkValues = disabled && !girisAcik && !baglantiKilidi;

  // Cihaz onayı metni: YALNIZ bekleyen START'ın command_id'siyle eşleşen ack sayılır (eski/başka
  // komutun onayı sahte güvence olmasın). ok=true → PWM cihazda uygulandı; false → cihaz reddetti
  // (termal kilit / doğrulama); null → 2 sn içinde onay gelmedi.
  const guncelAck = bekleyenKomut && deviceAck && deviceAck.commandId === bekleyenKomut ? deviceAck : null;
  let ackMetni: string | null = null;
  let ackRenk: string = colors.textSecondary;
  if (bekleyenKomut && !guncelAck) {
    ackMetni = t("kontrol.panel.ackBekleniyor");
  } else if (guncelAck?.ok === true) {
    const ms = typeof guncelAck.latencyMs === "number" ? ` (${guncelAck.latencyMs} ms)` : "";
    ackMetni = t("kontrol.panel.ackOk", { ms });
    ackRenk = colors.good;
  } else if (guncelAck?.ok === false) {
    ackMetni = t("kontrol.panel.ackRed");
    ackRenk = colors.dangerText;
  } else if (guncelAck) {
    ackMetni = t("kontrol.panel.ackGelmedi");
    ackRenk = colors.warn;
  }

  const columns = layout === "columns";
  const compact = layout === "compact";
  const bildirilen = (deger: number | null | undefined, basamak = 0) =>
    typeof deger === "number" && Number.isFinite(deger) ? ondalikMetni(deger, basamak) : "-";
  const yuzde = (deger: number | null | undefined, basamak = 0) => {
    const metin = bildirilen(deger, basamak);
    return metin === "-" ? metin : t("ai.ortak.yuzde", { deger: metin });
  };

  const sicaklik = olcum("objectTemp") ? (
    /* #121: >45 °C uyarısı yalnız-RENK değil: simge + metin. */
    <View style={s.temperature}
      accessible accessibilityLabel={objectTemp > 45 ? t("kontrol.panel.sicaklikYuksekEtiketi", { sicaklik: ondalikMetni(objectTemp, 1) }) : t("kontrol.panel.sicaklikEtiketi", { sicaklik: ondalikMetni(objectTemp, 1) })}>
      {objectTemp > 45 ? <TriangleAlert color={colors.warn} size={d.type.body} /> : null}
      <Text style={[s.quiet, s.number, objectTemp > 45 && s.warm]}>{ondalikMetni(objectTemp, 1)} °C</Text>
    </View>
  ) : running ? (
    /* "ÖLÇÜLMÜYOR" İLE "SERİN" AYRILIR: ölçülmeyen bobinde kısa çizgi, sesli okumada "ölçüm yok, otomatik termal durdurma uygulanmaz".
       Hangi bobinin ölçtüğü numaradan TAHMİN edilmez: tek kaynak `measuredFields` (backend, gelen telemetriden). Karttan sürülen bobinler
       (`live_state.STM_COIL_IDS`) sıcaklık bildirmez; buraya bobin SAYISI yazılmaz, bayatlar. */
    <View accessible accessibilityLabel={t("kontrol.panel.sicaklikOlcumuYok")}><Text style={[s.quiet, s.number]}>{bildirilen(null)} °C</Text></View>
  ) : null;

  /* A11y (#67): durum YALNIZ-RENK değil: nokta + metin. */
  const unconfirmed = stopUnconfirmed && connected && !running;
  const readyText = stopPending ? t("kontrol.ekran.durduruluyor") : t("kontrol.bobin.hazir");
  const readyLabel = stopPending ? t("kontrol.panel.durumDurduruluyorEtiketi") : t("kontrol.panel.durumHazirEtiketi");
  const durum = (
    <View style={s.status}>
      <View style={s.state}>
        <View style={[s.dot, running ? s.dotRunning : (!connected || unconfirmed) && s.dotMissing]} accessibilityElementsHidden importantForAccessibility="no" />
        <Text
          style={[s.quiet, running ? s.running : (!connected || unconfirmed) && s.warm]}
          accessibilityLabel={running ? t("kontrol.panel.durumAktifEtiketi") : unconfirmed ? t("kontrol.panel.durumDogrulanamadiEtiketi") : connected ? readyLabel : t("kontrol.panel.durumCevrimdisiEtiketi")}
        >
          {running ? t("ayarlar.sistemDurumu.aktif") : unconfirmed ? t("kontrol.bobin.dogrulanamadi") : connected ? readyText : cihazBaglantisiYok ? t("kontrol.bobin.offline") : t("kontrol.panel.bobinBagliDegil")}
        </Text>
      </View>
      {sicaklik}
    </View>
  );

  /* ÖLÇÜLMEYEN ALAN KISA ÇİZGİ, SIFIR DEĞİL: `0,00 mT` "ölçtüm, sıfır çıktı" diye okunur. Akım sensörü kapalıyken (CH4 · Y154) "A" hiç
     çizilmez. Y69: istenen DC%'nin yanında kartın UYGULADIĞI duty; bildirilmediyse "-", 0 gerçek değerdir. KT1 (Y395): faz da kartın
     bildirdiğidir, giriş kutusu değil. */
  const okumalar = running ? (
    <View style={s.readings}>
      {connected && typeof remainingSec === "number" ? <TimeLeft seconds={remainingSec} /> : null}
      <Reading label="Hz" value={frequencyHz > 0 ? measureText(frequencyHz) : "-"} />
      <Reading label={t("kontrol.panel.dcYuzde")} value={dutyCycle > 0 ? yuzde(dutyCycle) : "-"} />
      <Reading label={t("kontrol.panel.uygYuzde")} value={yuzde(dutyEtkin, 1)} />
      <Reading label="°" value={bildirilen(fazDerece)} />
      <Reading label="mT" value={olcum("magneticMt") ? bildirilen(magneticMt, 2) : "-"} />
      {akimOlcumu ? <Reading label="A" value={olcum("currentA") ? bildirilen(currentA, 3) : "-"} /> : null}
    </View>
  ) : null;

  const sureHatasi = !baglantiKilidi && sureDk === null;
  /** Bütün satırlarda aynı alan ve düğmeler var: ekran okuyucu hangi bobinin olduğunu da okur (YE-12). */
  const named = (name: string) => `${t("kontrol.bobin.baslik", { id: coilId })} · ${name}`;
  const kutu = (label: string, value: string, onChangeText: (v: string) => void, style: object, hatali = false) => (
    <View style={columns ? style : s.field}>
      <TextField label={label} accessibilityLabel={named(label)} hideLabel={columns} invalid={hatali} value={decimalText(value)} onChangeText={(v) => onChangeText(v.replace(",", "."))} editable={!baglantiKilidi} keyboardType="numeric" selectTextOnFocus />
    </View>
  );
  const kutular = usesBulkValues || (compact && !expanded) ? null : (
    <View style={columns ? s.columnFields : s.fields}>
      {kutu(t("kontrol.panel.frekansHz"), freq, setFreq, s.colFrequency)}
      {showAdvanced ? kutu(t("kontrol.panel.dutyYuzde"), duty, setDuty, s.colSmall) : null}
      {showAdvanced ? kutu(t("kontrol.panel.fazDerece"), phase, setPhase, s.colSmall) : null}
      {kutu(t("kontrol.panel.sureDk"), duration, setDuration, s.colDuration, sureHatasi)}
    </View>
  );

  /** Kutuları görünmeyen duty / faz üst satırdan farklıysa yazılır. */
  const gizliFark = !usesBulkValues && (!showAdvanced || (compact && !expanded)) && (duty !== String(defaultDuty) || phase !== String(defaultPhase))
    ? t("kontrol.panel.ozetGelismis", { duty: decimalText(duty.trim() || String(defaultDuty)), faz: decimalText(phase.trim() || String(defaultPhase)) }) : null;

  const numara = (
    onToggleSelected ? (
      <Pressable style={[s.box, !connected && s.boxMissing, selected && s.boxSelected]} onPress={() => onToggleSelected(coilId)}
        accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={selectLabel} testID={`coil-select-${coilId}`}>
        <Text style={s.boxText}>{coilId}</Text>
      </Pressable>
    ) : <View style={s.box} accessible accessibilityLabel={t("kontrol.bobin.baslik", { id: coilId })}><Text style={s.boxText}>{coilId}</Text></View>
  );

  const ozet = t("kontrol.panel.ozet", { hz: decimalText(freq.trim() || String(defaultFreq)), dk: decimalText(duration.trim() || "-") });
  const orta = compact && !usesBulkValues ? (
    <Pressable style={s.summary} onPress={() => setExpanded((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={`${t("kontrol.bobin.baslik", { id: coilId })}, ${ozet}`} testID={`coil-row-toggle-${coilId}`}>
      <View style={s.summaryWords}>
        <Text style={s.summaryText}>{ozet}</Text>
        {gizliFark ? <Text style={s.quiet}>{gizliFark}</Text> : null}
        {running || !connected || unconfirmed || stopPending ? durum : null}
      </View>
      {tintIcon(expanded ? <ChevronUp /> : <ChevronDown />, colors.textSecondary, d.control.icon)}
    </Pressable>
  ) : (
    <View style={s.grow}>
      {durum}
      {gizliFark ? <Text style={s.quiet}>{gizliFark}</Text> : null}
    </View>
  );

  /* ⚠️ ETİKET DURUMA GÖRE (sahip isteği 2026-09-11): bobin ÇALIŞIRKEN bu düğme güncellemedir, bobin yeniden başlamaz → "Uygula".
     DURDURMA ASLA KİLİTLENMEZ (D1.82 · Y47): telemetri kaybında bobin "çalışmıyor" görünse de, kendi START isteği uçuştayken de basılır;
     durdurma komutu idempotenttir. Boştayken küçük simge, çalışırken adıyla. */
  const seansKilidi = useLock()({ module: "seans", permission: "session.start" });
  const dugmeler = (
    <View style={[s.actions, !running && s.actionsIdle]}>
      {usesBulkValues ? null : (
        <Button
          variant="secondary"
          icon={d.phone ? undefined : running ? <RefreshCw /> : <Play />}
          label={running ? t("kontrol.panel.uygula") : t("kontrol.panel.baslat")}
          accessibilityLabel={named(running ? t("kontrol.panel.guncelleEtiketi") : t("kontrol.panel.baslatEtiketi"))}
          accessibilityHint={disabled ? kilitNedeni : latchReason}
          onPress={() => void sendCommand(true)}
          disabled={isDisabled || loading || latchReason !== undefined}
          locked={running ? null : seansKilidi}
        />
      )}
      {running ? (
        <Button variant="dangerOutline" stops icon={<StopSquare />} label={t("kontrol.panel.durdur")} accessibilityLabel={named(t("kontrol.panel.durdurEtiketi"))}
          onPress={() => void sendCommand(false)} />
      ) : (
        <IconButton stops label={named(t("kontrol.panel.durdurEtiketi"))} onPress={() => void sendCommand(false)}>
          <StopSquare color={colors.dangerText} size={d.control.icon} />
        </IconButton>
      )}
    </View>
  );

  return (
    <View style={s.panel} testID={`coil-params-${coilId}`}>
      <View style={s.row}>
        {numara}
        {orta}
        {columns ? kutular ?? okumalar : null}
        {dugmeler}
      </View>
      {columns ? null : kutular}
      {columns && !kutular ? null : okumalar}
      {sureHatasi && kutular ? <Message text={t("kontrol.ekran.sureOlmaz")} live="polite" /> : null}

      {/* A-47: 48 °C üstü YALNIZ GÖRSEL UYARI. Otomatik durdurma YOK (sahip kararı) — metin bunu
          AÇIKÇA söyler ki operatör var olmayan bir korumaya güvenmesin; durdurma kararı operatörde
          (Durdur / ACİL DURDUR). A11y (#68): yanık riski ekran-okuyucuya duyurulur. */}
      {sicaklikUyarisi ? (
        <Message testID="sicaklik-uyarisi" text={t("kontrol.panel.sicaklikUyari", { esik: SICAKLIK_UYARI_ESIGI_C, sicaklik: ondalikMetni(objectTemp, 1) })} />
      ) : null}

      {/* A11y (#68): komut / durdurma-onaylanamadı gibi güvenlik uyarıları ekran-okuyucuya DUYURULUR. */}
      {error ? <Message text={error} /> : null}
      {unrecorded && record ? (
        <Text style={[s.quiet, s.warm]} testID={`coil-unrecorded-${coilId}`} accessibilityLiveRegion="polite">{record.missingText}</Text>
      ) : null}

      {/* CİHAZ ONAYI (saha 2026-09-08): "butona dokundum, PWM başladı mı?" — broker PUBACK'i değil,
          ESP'nin kendi `ack`i (firmware isActive()). Backend `coil_ack` WS olayı ms içinde gelir;
          'Aktif' rozeti 3 sn'lik status telemetrisinden geldiği için tek başına geç kalıyordu. */}
      {ackMetni ? (
        <Text style={[s.quiet, { color: ackRenk }]} testID="cihaz-onayi" accessibilityRole="text" accessibilityLiveRegion="polite">{ackMetni}</Text>
      ) : null}

      {connected || !cihazBaglantisiYok || !connectionNote ? null : eslesmemis ? (
        <View style={s.noteAction}>
          <Button variant="link" label={t("kabuk.baglanti.eslesmemis")} onPress={eslesmeRehberiniAc} testID={`bobin-eslesme-${coilId}`} />
        </View>
      ) : (
        <Text style={[s.quiet, s.warm]}>{t("kontrol.panel.cihazaBaglantiYok")}</Text>
      )}
    </View>
  );
}

/** "columns" yerleşiminin sütun başlıkları; sütun enleri satırla aynı stilden. `values` kapalıysa (Toplu Başlat seansı) kutu başlığı yazılmaz. */
export function CoilColumnsHeader({ showAdvanced, values }: { showAdvanced: boolean; values: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const cell = (label: string, style: object) => <Text style={[s.head, style]}>{label}</Text>;
  return (
    <View style={[s.panel, s.row]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {cell(t("kontrol.panel.sutunSecim"), s.headBox)}
      {cell(t("kontrol.bobin.sutunDurum"), s.grow)}
      {values ? (
        <View style={s.columnFields}>
          {cell(t("kontrol.panel.frekansHz"), s.colFrequency)}
          {showAdvanced ? cell(t("kontrol.panel.dutyYuzde"), s.colSmall) : null}
          {showAdvanced ? cell(t("kontrol.panel.fazDerece"), s.colSmall) : null}
          {cell(t("kontrol.panel.sureDk"), s.colDuration)}
        </View>
      ) : null}
      <View style={s.actions} />
    </View>
  );
}

function Message({ text, testID, live = "assertive" }: { text: string; testID?: string; live?: "assertive" | "polite" }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.message}>
      <CircleAlert color={colors.dangerText} size={s.messageIcon.width} />
      <Text style={s.messageText} testID={testID} accessibilityRole="alert" accessibilityLiveRegion={live}>{text}</Text>
    </View>
  );
}

/** Kalan süre sunucudan saniye olarak gelir (saat değil: telefonun saati kayık olabilir); iki yayın arasında burada sayılır. Süreyi kart ve sunucu uygular. */
function TimeLeft({ seconds }: { seconds: number }): ReactNode {
  const { t } = useTranslation();
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    const tick = () => setLeft(Math.ceil((end - Date.now()) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return <Reading label={t("kontrol.panel.kalan")} value={clockText(left)} />;
}

function Reading({ label, value }: { label: string; value: string }): ReactNode {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.reading}>
      <Text style={s.readingValue} numberOfLines={1}>{value}</Text>
      <Text style={s.quiet}>{label}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    panel: { gap: d.space.sm, paddingVertical: d.space.sm, paddingHorizontal: d.layout.pad },
    // Telefonda numara + değerler + düğmeler tek satır (tasarım s. 144); büyük yazıda düğmeler alta iner.
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.phone ? d.space.sm : d.space.md },
    grow: { ...fillWrapRow(d.phone ? 90 : 110), minWidth: 0 },
    summaryWords: { flex: 1, minWidth: 0 },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    number: { fontVariant: ["tabular-nums"] },
    warm: { color: colors.warn },
    running: { color: colors.accent, fontWeight: "600" },
    head: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    headBox: { width: d.control.main },
    box: {
      width: d.phone ? d.control.min : d.control.main,
      minHeight: d.control.min,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
    },
    boxMissing: { borderStyle: "dashed" },
    boxSelected: { borderWidth: 2, borderColor: colors.accent, backgroundColor: colors.accentSoft },
    boxText: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    status: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.sm },
    /** Nokta yazısından ayrılmaz: dar yerde yazı kendi içinde sarar. */
    state: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: d.space.sm },
    dot: { width: d.space.sm, height: d.space.sm, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.textSecondary },
    dotRunning: { backgroundColor: colors.accent, borderColor: colors.accent },
    dotMissing: { borderColor: colors.warn },
    temperature: { flexDirection: "row", alignItems: "center", gap: d.space.xs },
    summary: { ...fillWrapRow(100), minWidth: 0, minHeight: d.control.min, flexDirection: "row", alignItems: "center", gap: d.phone ? d.space.xs : d.space.sm },
    summaryText: { color: colors.text, fontSize: d.type.body },
    readings: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.lg, rowGap: d.space.xs },
    reading: { flexDirection: "row", alignItems: "baseline", gap: d.space.xs },
    readingValue: { color: colors.text, fontSize: d.type.body - 1, fontWeight: "600", fontVariant: ["tabular-nums"] },
    columnFields: { flexDirection: "row", gap: d.space.sm },
    colFrequency: { width: d.control.main * 2 },
    colSmall: { width: d.control.main * 1.4 },
    colDuration: { width: d.control.main * 1.8 },
    fields: { flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
    field: { flexGrow: 1, flexBasis: d.phone ? "40%" : 110 },
    actions: { flexDirection: "row", alignItems: "center", gap: d.space.sm, minWidth: d.phone ? 0 : 160 },
    // Telefonda durdurma simgesi panelin kenarına yaslanır: "100 Hz · 20 dk" tek satıra sığar.
    actionsIdle: d.phone ? { marginRight: -d.space.md } : {},
    message: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    messageIcon: { width: d.type.body },
    messageText: { flex: 1, color: colors.dangerText, fontSize: d.type.small },
    noteAction: { flexDirection: "row" },
  });

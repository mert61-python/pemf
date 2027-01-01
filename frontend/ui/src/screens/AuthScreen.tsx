// Author: mertaygn, cglrgrkn
/**
 * Giriş · kayıt · şifre sıfırlama (web + telefon, tek kod; tasarım s. 128–131, 158). Geniş pencerede solda ürünün kabini, sağda form; kayıt
 * iki sütunlu panel. Eksik ve yanlış kutunun nedeni kutunun ALTINDA, sunucu hatası düğmenin üstünde yazar.
 */
import { type RefObject, useEffect, useRef, useState } from "react";
import { BackHandler, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, type TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Check, Eye, EyeOff, Lock, LogIn, Mail, Send, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { LangPicker } from "@/components/domain/LangPicker";
import { PasswordRules } from "@/components/domain/PasswordRules";
import { Button } from "@/components/ui/Button";
import { CabinDrawing } from "@/components/ui/CabinDrawing";
import { CABIN_VIEW } from "@/components/ui/cabinPaths";
import { EstopLatchBand } from "@/components/ui/EstopLatchBand";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { IconButton } from "@/components/ui/IconButton";
import { InfoLine } from "@/components/ui/InfoLine";
import { Notice } from "@/components/ui/Notice";
import { TextField, type TextFieldProps } from "@/components/ui/TextField";
import { FIRMA } from "@/config/company";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { useFocusedFieldScroll } from "@/hooks/useFocusedFieldScroll";
import { KAV_BEHAVIOR_PENCERE } from "@/hooks/useKeyboard";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";
import { useResponsive } from "@/hooks/useResponsive";
import { platformConfirm } from "@/services/apiClient";
import { hasEdgeSpace, isEmailValid, isPasswordValid, isResearchEmail } from "@/services/authApi";
import { sendPasswordReset, signInUser, signUpUser } from "@/services/supabaseAuth";
import { STM_BOBIN_SAYISI } from "@/services/coilVisibility";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";

const LOGO = require("../../assets/icon.png");

type Mode = "login" | "register" | "reset";
type Field = "firstName" | "lastName" | "email" | "password" | "confirm";

/** Kabin çizimi ile formun yan yana sığdığı en dar pencere. */
const SPLIT_MIN = 1100;
/** Kayıt panelinin iki sütuna ayrıldığı en dar pencere. */
const TWO_COLUMNS_MIN = 900;
/** Sol yarıda çizimin dışında kalan yükseklik: marka, ürün cümlesi, boşluklar. */
const AROUND_CABIN = 320;
const CABIN_RATIO = CABIN_VIEW.width / CABIN_VIEW.height;
const MIN_CABIN = 210;
/** Sol yarıda çizim bundan dar kalacaksa hiç çizilmez: kısa pencerede yer yazılarındır. */
const MIN_PANEL_CABIN = 120;
/** Çizim, kutuları ekranın altına itmeyecek kadar yer varsa durur. */
const CABIN_MIN_HEIGHT = 760;
const ALL_COILS = Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => i + 1);
const LIT_COILS = [4, 5, 7];

/**
 * CH1 · Y151 (çoklu hesap): `hesapEkleme` → "Hesap ekle" kipi. Etkin hesap bu cihazda AÇIK KALIR (park edildi); giriş yapılan yeni hesap
 * etkin olur, ikisi arasında üst menüdeki "E-posta hesapları"ndan geçilir. `onVazgec` → giriş yapmadan önceki hesaba dön.
 * BG81: `sessionEnded` → oturum kendiliğinden bitti; ekran nedenini söyler (eskiden giriş ekranı birden geliyordu).
 */
export function AuthScreen({ hesapEkleme = false, onVazgec, sessionEnded = false }: {
  hesapEkleme?: boolean; onVazgec?: () => void; sessionEnded?: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { width } = useResponsive();
  const insets = useSafeAreaInsets();
  // Yüzen ACİL DURDUR çubuğu görünürken formun sonu altında kalmasın.
  const [stopHeight, setStopHeight] = useState(0);
  const { ref: scrollRef, events: scrollEvents } = useFocusedFieldScroll(true, stopHeight && stopHeight + STOP_BAR_GAP);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // Kayıt profili (yalnız Kayıt ol kipinde) — Supabase user_metadata'ya yazılır.
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [title, setTitle] = useState("");         // ünvan (örn. Vet. Hekim)
  const [phone, setPhone] = useState("");         // kişisel cep
  const [clinicName, setClinicName] = useState("");
  const [clinicPhone, setClinicPhone] = useState(""); // klinik acil telefon (AiHub arama)
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [address, setAddress] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  // Klavye "Git/Bitti" tuşu devre-dışı butonu ATLAYIP submit'i çağırabildiği için senkron kilit.
  const submittingRef = useRef(false);
  const [error, setError] = useState("");                                      // sunucunun yanıtı
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});    // kutunun altında yazanlar
  const [notice, setNotice] = useState("");                                    // olumlu mesaj (yeşil)
  const { open: typing, lift } = useKeyboardLift();
  // Klavye "İleri" odak zinciri (ad → soyad → … → e-posta → şifre → tekrar; klinik → şehir → … → gönder).
  const lastNameRef = useRef<TextInput>(null);
  const titleRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const pwRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const clinicNameRef = useRef<TextInput>(null);
  const cityRef = useRef<TextInput>(null);
  const districtRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const clinicPhoneRef = useRef<TextInput>(null);

  const isRegister = mode === "register";
  const isReset = mode === "reset";
  const confirmOk = !isRegister || (confirm.length > 0 && confirm === password);

  /** Eksik ya da yanlış kutular; sıra ekrandaki sıradır. Kayıtta zorunlu yalnız ad + soyad; klinik adı / şehir / ilçe isteğe bağlı (Y771 (7)). */
  const problems: [Field, string][] = [];
  if (isRegister && !(firstName.trim() && lastName.trim())) problems.push([firstName.trim() ? "lastName" : "firstName", t("giris.hata.adSoyadEksik")]);
  if (!isEmailValid(email)) problems.push(["email", email.trim() ? t("giris.hata.gecersizEposta") : t("giris.hata.epostaYaz")]);
  if (isRegister && hasEdgeSpace(password)) problems.push(["password", t("giris.hata.sifreBosluk")]);
  else if (isRegister && !isPasswordValid(password)) problems.push(["password", t("giris.hata.sifreKurallari")]);
  if (!confirmOk) problems.push(["confirm", confirm ? t("giris.hata.sifrelerEslesmiyor") : t("giris.hata.sifreTekrarYaz")]);
  if (mode === "login" && !password.trim()) problems.push(["password", t("giris.hata.sifreGir")]);
  /** BG18 · BG36: gönderilemiyorsa İLK eksik; kayıtta basmadan da düğmenin üstünde yazar — düğme sessizce ölü kalmaz. */
  const missing = problems[0]?.[1];

  const clearErrors = () => { setError(""); setErrors({}); };
  /** Kutuya yazmaya başlayınca hatalar silinir. */
  const edit = (set: (v: string) => void) => (v: string) => { set(v); clearErrors(); };

  const switchMode = (m: Mode) => {
    setMode(m);
    clearErrors();
    // 2.4.5 #60: yeni form baştan açılır; ötekine yazılan şifre taşınmaz, gösteriliyorsa yeniden gizlenir.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    setPassword(""); setConfirm(""); setShowPw(false);
    // Kip değişince kayıt profil alanlarını temizle (giriş ↔ kayıt geçişinde eski değerler kalmasın).
    setFirstName(""); setLastName(""); setTitle(""); setPhone("");
    setClinicName(""); setClinicPhone(""); setCity(""); setDistrict(""); setAddress("");
    if (m !== "login") setNotice(""); // sıfırlama bilgisi girişe taşınır, diğerlerinde temizlenir
  };

  /** Telefonun geri tuşu (kabuk çizilmez, `useBackKey` burada yok): kayıt ve şifre sıfırlama girişe, hesap ekleme önceki hesaba döner. */
  const pressBack = (): boolean => {
    if (mode === "login" && !onVazgec) return false; // girişten geri: uygulamadan çıkılır
    if (loading) return true;
    const typed = [firstName, lastName, title, phone, clinicName, clinicPhone, city, district, address].some((v) => v.trim());
    if (mode === "login") onVazgec?.();
    else if (!typed) switchMode("login");
    else {
      void platformConfirm(t("kabuk.geri.formBaslik"), t("kabuk.geri.formGovde"), t("kabuk.geri.formOnay"), { tehlikeli: true })
        .then((ok) => { if (ok) switchMode("login"); });
    }
    return true;
  };
  const back = useRef(pressBack);
  back.current = pressBack;
  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => back.current());
    return () => listener.remove();
  }, []);

  const submit = async () => {
    // YENİDEN-GİRİŞ KİLİDİ: buton `loading` iken devre dışı, AMA klavyedeki "Git/Bitti" tuşu (`onSubmitEditing`) submit'i DOĞRUDAN
    // çağırdığından butonu atlıyordu → arka arkaya iki kayıt / giriş isteği (Supabase hız sınırı hatası, çift hesap denemesi). Ref ile
    // kapıla: state güncellemesi asenkron olduğundan `loading` tek başına yeterli değil.
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await doSubmit();
    } finally {
      submittingRef.current = false;
    }
  };

  const doSubmit = async () => {
    clearErrors(); setNotice("");
    if (problems.length > 0) {
      // "Şifreler eşleşmiyor" kutunun altında zaten canlı yazar.
      setErrors(Object.fromEntries(problems.filter(([field]) => field !== "confirm" || !confirm)));
      return;
    }
    setLoading(true);

    // Şifre sıfırlama — e-postaya bağlantı gider; yeni şifre onay sayfasında belirlenir (Supabase).
    if (isReset) {
      const r = await sendPasswordReset(email);
      setLoading(false);
      if (r.ok) {
        switchMode("login");
        setNotice(t("giris.sifirlama.gonderildi"));
      } else setError(r.error || t("giris.sifirlama.gonderilemedi"));
      return;
    }

    // Kayıt — Supabase autoconfirm AÇIK olduğundan oturum ANINDA kurulur; doğrulama e-postası YOK.
    // (2026-08-06 sahip kararı: doğrulama akışı tümüyle kaldırıldı — bkz. services/supabaseAuth.ts)
    if (isRegister) {
      const r = await signUpUser(email, password, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
        title: title.trim(),
        phone: phone.trim(),
        clinic_name: clinicName.trim(),
        clinic_phone: clinicPhone.trim(),
        city: city.trim(),
        district: district.trim(),
        address: address.trim(),
      });
      setLoading(false);
      // Kayıt başarılıysa oturum zaten açıldı → AuthContext.onAuthStateChange uygulamayı OTOMATİK açar.
      if (!r.ok) setError(r.error || t("giris.hata.kayitBasarisiz"));
      return;
    }

    // Giriş — başarıda AuthContext (onAuthStateChange) uygulamayı OTOMATİK açar.
    const r = await signInUser(email, password);
    setLoading(false);
    if (r.ok) return;
    if (r.wrongCredentials) setErrors({ password: r.error });
    else setError(r.error || t("giris.hata.girisBasarisiz"));
  };

  // .edu: "Klinik" yerine "Kurum" yazar ve Araştırma Modu'nun açılacağı söylenir.
  const academic = isRegister && isResearchEmail(email);
  const split = !d.phone && width >= SPLIT_MIN && !isRegister;
  const twoColumns = !d.phone && width >= TWO_COLUMNS_MIN;
  const hasErrors = !!error || Object.keys(errors).length > 0;

  const heading = isReset ? t("giris.sifirlama.baslik") : isRegister ? t("giris.hesapOlustur") : t("giris.girisYap");
  const switchLink = (
    <View style={s.switchRow}>
      <Text style={s.switchText}>{(isRegister ? t("giris.gecis.hesapVar") : t("giris.gecis.hesapYok")).trim()}</Text>
      <Button variant="link" label={isRegister ? t("giris.gecis.girisYap") : t("giris.gecis.kayitOl")} onPress={() => switchMode(isRegister ? "login" : "register")} />
    </View>
  );

  const emailField = (
    <TextField
      label={t("giris.alan.eposta")}
      icon={<Mail />}
      inputRef={emailRef}
      value={email}
      onChangeText={edit(setEmail)}
      placeholder={t("giris.ornek.eposta")}
      error={errors.email}
      invalid={!!errors.email || (!isRegister && !!password && !!errors.password)} // e-posta ile şifre uyuşmadı: hangisinin yanlış olduğu bilinmez
      hint={academic ? t("giris.arastirmaIpucu") : undefined}
      keyboardType="email-address"
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="email"
      textContentType="emailAddress"
      returnKeyType="next"
      blurOnSubmit={false}
      onSubmitEditing={() => pwRef.current?.focus()}
    />
  );
  const passwordField = (
    <TextField
      label={t("giris.alan.sifre")}
      icon={<Lock />}
      right={
        <View style={s.eyeSlot}>
          <IconButton label={t("giris.alan.sifreGoster")} onPress={() => setShowPw((v) => !v)}>
            {showPw ? <EyeOff size={s.eye.width} color={colors.textSecondary} /> : <Eye size={s.eye.width} color={colors.textSecondary} />}
          </IconButton>
        </View>
      }
      inputRef={pwRef}
      value={password}
      // Yazılan değiştirilmez. Klavyenin / panonun sona eklediği boşluk girişi engellemez: servis olmazsa boşluksuzunu da dener
      // (`tryPasswordForms`). Kayıtta boşlukla başlayan / biten şifre nedeni yazılarak reddedilir.
      onChangeText={edit(setPassword)}
      placeholder={t("giris.alan.sifre")}
      error={errors.password}
      secureTextEntry={!showPw}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={isRegister ? "new-password" : "current-password"}
      textContentType={isRegister ? "newPassword" : "password"}
      returnKeyType={isRegister ? "next" : "go"}
      blurOnSubmit={!isRegister}
      onSubmitEditing={isRegister ? () => confirmRef.current?.focus() : submit}
    />
  );

  /** Kayıt kutuları: ad ve soyad dışında isteğe bağlı; klavyede "İleri" sıradaki kutuya geçer. */
  const profileField = (
    label: string, value: string, set: (v: string) => void, next: () => void, ref: RefObject<TextInput | null> | undefined, extra: Partial<TextFieldProps> = {},
  ) => (
    <TextField label={label} optionalText={t("giris.alan.istegeBagli")} value={value} onChangeText={edit(set)} inputRef={ref} autoCapitalize="words" autoCorrect={false} returnKeyType="next" blurOnSubmit={false} onSubmitEditing={next} {...extra} />
  );
  const focus = (ref: RefObject<TextInput | null>) => () => ref.current?.focus();

  const messages = (
    <>
      {notice ? <Notice tone="good" text={notice} live="polite" /> : null}
      {error ? <Notice tone="danger" text={error} live="assertive" /> : null}
    </>
  );
  // Eksik varken de BASILIR: basınca neden olmadığını kutunun altında söyler (BG18).
  const submitButton = (
    <Button
      icon={isReset ? <Send /> : isRegister ? <Check /> : <LogIn />}
      label={isReset ? t("giris.sifirlama.gonder") : heading}
      onPress={submit}
      loading={loading}
      block
    />
  );

  /** 2.4.5 #44: kayıtta neyin kabul edildiği — sitedeki formla aynı üç metin, sitedeki sayfasında açılır. */
  const legalLink = (page: string, label: string) => (
    <Button variant="link" label={label} onPress={() => { Linking.openURL(`${FIRMA.site}/${page}`).catch(() => undefined); }} />
  );

  const signInForm = (
    <View style={[s.form, split && s.formCentered]}>
      {split ? null : <Brand drawing={!isReset && !hesapEkleme} />}
      <View style={s.headingGroup}>
        <Text style={s.heading} accessibilityRole="header">{heading}</Text>
        {isReset ? <Text style={s.lead}>{t("giris.sifirlama.aciklama")}</Text> : null}
      </View>
      {emailField}
      {isReset ? null : passwordField}
      {isReset ? null : (
        <View style={s.forgot}><Button variant="link" label={t("giris.sifremiUnuttum")} onPress={() => switchMode("reset")} /></View>
      )}
      {messages}
      {submitButton}
      {isReset ? (
        <View style={s.back}><Button variant="link" icon={<ArrowLeft />} label={t("giris.giriseDon")} onPress={() => switchMode("login")} /></View>
      ) : (
        <>
          {/* UX-073 (Y562): ilk girişte internetin ŞART olduğu, sonra gerekmediği söylenir. Giriş + kayıtta (ikisi de sunucuya gider). */}
          <Text style={s.note} testID="giris-internet-notu">{t("giris.internetNotu")}</Text>
          <View style={s.divider} />
          {switchLink}
          <Text style={s.footnote}>{t("giris.altBilgi")}</Text>
        </>
      )}
    </View>
  );

  const registerForm = (
    <View style={s.register}>
      <View style={s.registerHead}>
        <Text style={[s.heading, s.registerTitle]} accessibilityRole="header">{heading}</Text>
        {switchLink}
      </View>
      <View style={[s.panel, twoColumns && s.panelColumns]}>
        <View style={[s.section, twoColumns && s.half]}>
          <Text style={s.sectionTitle} accessibilityRole="header">{t("giris.siz")}</Text>
          <View style={s.row}>
            <View style={s.cell}>{profileField(t("giris.alan.ad"), firstName, setFirstName, focus(lastNameRef), undefined, { optionalText: undefined, error: errors.firstName })}</View>
            <View style={s.cell}>{profileField(t("giris.alan.soyad"), lastName, setLastName, focus(titleRef), lastNameRef, { optionalText: undefined, error: errors.lastName, invalid: !!errors.lastName || (!!errors.firstName && !lastName.trim()) })}</View>
          </View>
          <View style={[s.row, s.boxesLevel]}>
            <View style={s.cell}>{profileField(t("giris.alan.unvan"), title, setTitle, focus(phoneRef), titleRef, { placeholder: t("giris.ornek.unvan") })}</View>
            <View style={[s.cell, s.phoneNumber]}>{profileField(t("giris.alan.cepTelefonu"), phone, setPhone, focus(emailRef), phoneRef, { placeholder: t("giris.ornek.cep"), keyboardType: "phone-pad" })}</View>
          </View>
          {emailField}
          <View style={s.row}>
            <View style={s.cell}>{passwordField}</View>
            <View style={s.cell}>
              <TextField
                label={t("giris.alan.sifreTekrar")}
                icon={<Lock />}
                right={confirm.length === 0 ? null : confirmOk ? <Check size={s.eye.width} color={colors.good} /> : <X size={s.eye.width} color={colors.dangerText} />}
                inputRef={confirmRef}
                value={confirm}
                onChangeText={edit(setConfirm)}
                placeholder={t("giris.alan.sifre")}
                error={errors.confirm}
                invalid={!!errors.confirm || (confirm.length > 0 && !confirmOk)}
                secureTextEntry={!showPw}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={focus(clinicNameRef)}
              />
              {confirm.length > 0 && !confirmOk ? <Text style={s.fieldError} testID="giris-sifre-farkli">{t("giris.hata.sifrelerEslesmiyor")}</Text> : null}
            </View>
          </View>
          <PasswordRules password={password} />
        </View>
        <View style={[s.section, twoColumns ? [s.half, s.sectionRight] : s.sectionBelow]}>
          <Text style={s.sectionTitle} accessibilityRole="header">{academic ? t("giris.klinik.kurumBaslik") : t("giris.klinik.baslik")}</Text>
          {profileField(academic ? t("giris.klinik.kurumAdi") : t("giris.klinik.ad"), clinicName, setClinicName, focus(cityRef), clinicNameRef)}
          <View style={[s.row, s.boxesLevel]}>
            <View style={s.cell}>{profileField(t("giris.klinik.sehir"), city, setCity, focus(districtRef), cityRef)}</View>
            <View style={s.cell}>{profileField(t("giris.klinik.ilce"), district, setDistrict, focus(addressRef), districtRef)}</View>
          </View>
          {profileField(t("giris.klinik.adres"), address, setAddress, focus(clinicPhoneRef), addressRef, { autoCapitalize: "sentences" })}
          {profileField(t("giris.klinik.acilTelefon"), clinicPhone, setClinicPhone, submit, clinicPhoneRef, { keyboardType: "phone-pad", returnKeyType: "done", blurOnSubmit: true })}
        </View>
      </View>
      {messages}
      {missing && !hasErrors ? <InfoLine text={missing} testID="giris-eksik" /> : null}
      <View style={s.legalRow} testID="kayit-yasal">
        <Text style={s.switchText}>{t("giris.yasal.once")}</Text>
        {legalLink("kvkk", t("giris.yasal.kvkk"))}
        {legalLink("kullanim-sartlari", t("giris.yasal.kullanimSartlari"))}
        {legalLink("gizlilik", t("giris.yasal.gizlilik"))}
      </View>
      <View style={twoColumns ? s.registerFoot : s.registerFootStacked}>
        <Text style={[s.note, twoColumns && s.grow]} testID="giris-internet-notu">{t("giris.internetNotu")}</Text>
        <View style={twoColumns && s.registerSubmit}>{submitButton}</View>
      </View>
    </View>
  );

  return (
    <View style={s.root}>
      {/* [S4 adım 6] Android 11+ (API 30) edge-to-edge pencerede aktivite klavyeyle DARALMAZ; manifest adjustResize tek başına yetmez → orada
          da 'padding' gerekir. Karar tek kaynakta (hooks/useKeyboard.KAV_BEHAVIOR_PENCERE). */}
      <KeyboardAvoidingView behavior={KAV_BEHAVIOR_PENCERE} style={s.columns}>
        <ScrollView
          ref={scrollRef}
          {...scrollEvents}
          style={s.grow}
          contentContainerStyle={[s.content, {
            paddingTop: insets.top + s.edge.paddingVertical,
            paddingBottom: (typing ? 0 : insets.bottom) + s.edge.paddingVertical + stopHeight,
            paddingLeft: Math.max(s.edge.paddingHorizontal, insets.left),
            paddingRight: Math.max(s.edge.paddingHorizontal, insets.right),
          }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.topBar}>
            <View style={s.topBrand}>
              {isRegister ? (
                <>
                  <Image source={LOGO} style={s.logoSmall} resizeMode="contain" />
                  <Text style={s.topBrandText}>PEMF Vet</Text>
                </>
              ) : null}
            </View>
            {/* Y184: oturum açmadan da dil seçilebilsin (Ayarlar'la AYNI kayıt; bayrak kapalıyken çizilmez). */}
            <LangPicker short={d.phone} />
          </View>
          <View style={isRegister ? s.bandsWide : s.bands} testID="giris-bantlar">
            {/* GK6 YENİ-C13: boş ilk öğe — bant varsa `gap` onu dil düğmesinden ayırır, bant yoksa yer tutmaz. */}
            <View />
            {/* D1.81 · Y4 (Y23 ile tutarlı): oturum açılmamışken de mandal durumu ve "Kilidi aç" görünür (masaüstü yerel istemcidir:
                sıfırlama ucu oturum istemez). */}
            <EstopLatchBand />
            {hesapEkleme ? (
              <Notice
                text={t("giris.hesapEkleme.aciklama")}
                action={onVazgec ? <Button variant="secondary" label={t("giris.hesapEkleme.vazgec")} accessibilityLabel={t("giris.hesapEkleme.vazgecEtiketi")} onPress={onVazgec} /> : undefined}
                testID="hesap-ekleme-bandi"
              />
            ) : null}
            {sessionEnded ? <Notice tone="warn" text={t("giris.oturumBitti")} testID="giris-oturum-bitti" /> : null}
          </View>
          {isRegister ? registerForm : signInForm}
        </ScrollView>
        {split ? <BrandPanel stopSpace={stopHeight && stopHeight + insets.bottom} /> : null}
      </KeyboardAvoidingView>
      {/* D1.87 · A-58 / Y23 (sahip) + 1-C §9 #1: oturum açılmamışken / internet yokken de çalışan bobin DURDURULABİLİR. Görünürlük kuralı
          kabukla AYNI (çalışan bobin / seans / STM belirsiz / teyitsiz); yeri ekranın altı, klavye açıkken klavyenin üstü (kabuk gibi); boyu bileşenin. */}
      <GlobalEmergencyStop bottomOffset={lift} onYukseklik={setStopHeight} />
    </View>
  );
}

/** Kabin çizimi süstür: ekran okuyucu atlar, bobin durumu ANLATMAZ (oturum açılmadan kart durumu bilinmez). */
function Cabin({ maxWidth }: { maxWidth: number }) {
  const { t } = useTranslation();
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="giris-kabin">
      <CabinDrawing connected={ALL_COILS} running={LIT_COILS} content="cat" numbers={false} maxWidth={maxWidth} accessibilityLabel={t("giris.marka.altBaslik")} />
    </View>
  );
}

/** Geniş pencerede sol yarı: ürünün adı, kabini ve ne işe yaradığı. `stopSpace`: yüzen ACİL DURDUR'un örttüğü alt yer (YENİ-C6: cümleyi örtüyordu). */
function BrandPanel({ stopSpace }: { stopSpace: number }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { width, height } = useResponsive();
  const room = Math.min(width / 2 - 2 * s.brandPanel.paddingHorizontal, (height - AROUND_CABIN - stopSpace) * CABIN_RATIO);
  return (
    <View style={[s.brandPanel, { paddingBottom: s.brandPanel.paddingVertical + stopSpace }]}>
      <Image source={LOGO} style={[s.logo, s.logoAlone]} resizeMode="contain" />
      <Text style={s.brandName}>PEMF Vet</Text>
      <Text style={s.brandSub}>{t("giris.marka.altBaslik")}</Text>
      <View style={s.brandCabin}>{room >= MIN_PANEL_CABIN ? <Cabin maxWidth={Math.min(s.cabin.width, room)} /> : null}</View>
      <Text style={s.brandSub}>{t("giris.hosGeldin.urun")}</Text>
    </View>
  );
}

/** Telefonda ve dar pencerede formun üstü. Kısa ekranda ve büyük yazıda çizim yerini kutulara bırakır; şifre sıfırlarken ve üstte hesap
 *  ekleme açıklaması varken `drawing` kapalıdır: form ilk ekranda görünür. */
function Brand({ drawing }: { drawing: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { height } = useResponsive();
  const { fontScale } = useWindowDimensions();
  return (
    <>
      <View style={s.brandRow}>
        <Image source={LOGO} style={s.logo} resizeMode="contain" />
        <View style={s.grow}>
          <Text style={s.brandName}>PEMF Vet</Text>
          <Text style={s.brandSub}>{t("giris.marka.altBaslik")}</Text>
        </View>
      </View>
      {drawing && height / fontScale >= CABIN_MIN_HEIGHT ? <Cabin maxWidth={MIN_CABIN} /> : null}
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    // Kabin solda görünür ama ağaçta formdan SONRA gelir: klavye ve ekran okuyucu önce dile ve kutulara ulaşır.
    columns: { flex: 1, flexDirection: "row-reverse" },
    grow: { flex: 1, minWidth: 0 },
    content: { flexGrow: 1 },
    edge: { paddingVertical: d.phone ? d.space.md : d.space.xl, paddingHorizontal: d.phone ? d.space.lg + d.space.xs : d.space.xxl },
    topBar: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min },
    topBrand: { flex: 1, flexDirection: "row", alignItems: "center", gap: d.space.md },
    topBrandText: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    logoSmall: { width: d.space.xxl + d.space.sm, height: d.space.xxl + d.space.sm },
    bands: { width: "100%", maxWidth: d.layout.side, alignSelf: "center", gap: d.space.md },
    bandsWide: { width: "100%", maxWidth: d.layout.reading, alignSelf: "center", gap: d.space.md },

    form: { width: "100%", maxWidth: d.layout.side, alignSelf: "center", gap: d.space.lg, paddingTop: d.space.md },
    formCentered: { flexGrow: 1, justifyContent: "center", paddingTop: 0 },
    headingGroup: { gap: d.space.sm },
    heading: { color: colors.text, fontSize: d.phone ? d.type.screen : d.type.screen + 6, fontWeight: "700" },
    lead: { color: colors.textSecondary, fontSize: d.type.row },
    forgot: { alignItems: "flex-end", marginVertical: -d.space.sm },
    back: { alignItems: "flex-start" },
    note: { color: colors.textSecondary, fontSize: d.type.body },
    divider: { height: 1, backgroundColor: colors.line },
    switchRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.sm },
    switchText: { color: colors.textSecondary, fontSize: d.type.body },
    footnote: { color: colors.textTertiary, fontSize: d.type.small },

    register: { width: "100%", maxWidth: Math.round(d.layout.max * 0.7), alignSelf: "center", gap: d.layout.gap, paddingTop: d.phone ? d.space.md : d.space.xxl },
    registerHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    // Dar telefonda bölünmez, giriş bağlantısı alt satıra iner.
    registerTitle: fillWrapRow(),
    panel: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    panelColumns: { flexDirection: "row" },
    section: { padding: d.phone ? d.layout.pad : d.space.xl + d.space.xs, gap: d.space.md + 2 },
    half: { flex: 1, minWidth: 0 },
    sectionRight: { borderLeftWidth: 1, borderLeftColor: colors.line },
    sectionBelow: { borderTopWidth: 1, borderTopColor: colors.line },
    sectionTitle: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    // Yan yana iki kutu; yer daralınca (320 px, büyük yazı) alt alta iner.
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: d.space.lg, rowGap: d.space.md },
    // "Cep telefonu (isteğe bağlı)" iki satıra inerse kutular yine aynı hizada.
    boxesLevel: { alignItems: "flex-end" },
    // GK6 YENİ-B20: telefonda yarım satıra örnek numaranın son haneleri sığmıyordu → kutu tam satır.
    phoneNumber: d.phone ? { flexBasis: "100%" } : {},
    cell: { flexGrow: 1, flexShrink: 1, flexBasis: d.space.xxl * 4 + d.space.md, minWidth: 0, gap: d.space.sm - 2 },
    legalRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.lg },
    fieldError: { color: colors.dangerText, fontSize: d.type.small },
    registerFoot: { flexDirection: "row", alignItems: "center", gap: d.space.lg },
    registerSubmit: { minWidth: d.control.main * 5 },
    registerFootStacked: { gap: d.space.md },
    // 44 px'lik düğme kutuyu uzatmaz: şifre kutusu yanındakiyle aynı boyda kalır.
    eyeSlot: { marginVertical: -d.space.xs },
    eye: { width: d.control.icon },

    brandPanel: { width: "50%", paddingVertical: d.space.xxl + d.space.lg, paddingHorizontal: d.space.xxl + d.space.xl, backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.line },
    brandRow: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    brandName: { color: colors.text, fontSize: d.phone ? d.type.screen + 2 : d.type.screen + 10, fontWeight: "700", letterSpacing: -0.4 },
    brandSub: { color: colors.textSecondary, fontSize: d.phone ? d.type.body : d.type.row },
    brandCabin: { flex: 1, justifyContent: "center" },
    logo: { width: d.phone ? 52 : d.space.xxl * 2, height: d.phone ? 52 : d.space.xxl * 2 },
    logoAlone: { marginBottom: d.space.md },
    cabin: { width: d.layout.side + d.space.xxl * 5 },
  });

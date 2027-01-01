// Author: mertaygn, cglrgrkn
/**
 * OPERATÖR HIZLI GEÇİŞİ — tek makine, çoklu veteriner (2026-08-08).
 *
 * Üst barda "Aktif: Dr. X" çipi; dokununca cihazdaki operatörler listelenir, PIN ile saniyeler
 * içinde geçilir. İlk kullanımda giriş yapmış kişi kendini kaydeder (6 haneli PIN belirler).
 *
 * ⚠️ Bu ekran KİMLİK doğrular ama uygulamayı KİLİTLEMEZ: tam ekran bir kilit, seans sırasında
 * ACİL DURDUR'a erişimi geciktirirdi. Kimlik düşerse yalnız yazma yolları (hasta/seans/AI kaydı)
 * operatör seçilmesini ister — hasta güvenliği kontrolleri her zaman erişilebilir kalır.
 *
 * SG.G7 (sahip, 2026-10-13: "geçiş yap butonuna basılmıyor ne işe yarıyor bu buton mailler arası geçiş yapmıyor mu"): pencerenin
 * başlığı "Kullanıcı Değiştir" e-posta HESABI değiştirmek sanılıyordu; "Geçiş Yap" pasifken ETKİN görünüyordu (stil pasifliği
 * göstermiyordu) ve NEDEN basılmadığı söylenmiyordu; "Bu cihaza kaydol" amacını ve sonucunu anlatmıyordu; ad alanı PIN'in harf
 * aralıklı stilini taşıyordu. Artık: başlık ne yaptığını söyler ("Hekim Değiştir (bu cihaz)" — terim profile göre), tek satır
 * açıklama + mevcut çıkış akışına giden "Başka hesapla giriş yap" (yeni akış YOK: `onBaskaHesap` = AppShell'in teardown korumalı
 * çıkışı), pasif düğme soluk + erişilebilir pasif + neden satırı. Ev Sahibi profilinde cihaz tek kullanıcılıysa (kayıtlı operatör
 * yok) çok-hekimli klinik kavramı (liste / PIN / kaydol) gösterilmez; çip oturum e-postasını göstermeye devam eder. PIN kilidi,
 * kilitlenme (`lock`), Y113 davranışı DEĞİŞMEDİ.
 *
 * CH1 · Y151 (çoklu hesap): "Başka hesapla giriş yap" (çıkış akışı) → "E-posta hesapları" bağlantısı: `onBaskaHesap` artık hesap
 * menüsünü açar (`AccountMenu` — açık hesaplar, geçiş, ekleme, hesap başına çıkış). Metin hesap (e-posta) ile hekimi (PIN) AYIRIR.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ArrowRightLeft, Check, ChevronDown, ChevronRight, KeyRound, Lock, LogOut, Mail, User, UserPlus, Users } from "lucide-react-native";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { InfoLine } from "@/components/ui/InfoLine";
import { List, ListRow } from "@/components/ui/ListRow";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useAuth } from "@/context/AuthContext";
import { AUTO_LOCK_MS, useOperatorOptional } from "@/context/OperatorContext";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { activeProfile } from "@/services/activeProfile";
import { kimlikDbOkunamiyorMetni } from "@/utils/patientScope";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

const PIN_UZUNLUK = 6;

/** Profile göre kişi terimi (karar #12: araştırmacı bir HEKİM değildir). Varsayılan: klinik (hekim). */
export const terimler = (t: TFunction) => ({
  veterinarian: { tekil: t("hesap.terim.hekim.tekil"), cogul: t("hesap.terim.hekim.cogul"), cogulIle: t("hesap.terim.hekim.cogulIle"), baslik: t("hesap.terim.hekim.baslik"), secin: t("hesap.terim.hekim.secin"), sec: t("hesap.terim.hekim.sec"), kayit: t("hesap.terim.hekim.kayit") },
  researcher: { tekil: t("hesap.terim.arastirmaci.tekil"), cogul: t("hesap.terim.arastirmaci.cogul"), cogulIle: t("hesap.terim.arastirmaci.cogulIle"), baslik: t("hesap.terim.arastirmaci.baslik"), secin: t("hesap.terim.arastirmaci.secin"), sec: t("hesap.terim.arastirmaci.sec"), kayit: t("hesap.terim.arastirmaci.kayit") },
  pet_owner: { tekil: t("hesap.terim.kisi.tekil"), cogul: t("hesap.terim.kisi.cogul"), cogulIle: t("hesap.terim.kisi.cogulIle"), baslik: t("hesap.terim.kisi.baslik"), secin: t("hesap.terim.kisi.secin"), sec: t("hesap.terim.kisi.sec"), kayit: t("hesap.terim.kisi.kayit") },
});

export type Kip = "veterinarian" | "researcher" | "pet_owner";

/** `full`: ad ya da e-posta · `account`: "Hesap" · `icon`: yalnız simge · `row`: menü satırı (uzun e-posta alt satıra iner) ·
 * `line`: telefon başlığının altındaki satır (tek satır; TE-14 g) · `none`: yalnız pencere, açık mı çağıran söyler (`open`). */
export type OperatorChip = "full" | "account" | "icon" | "row" | "line" | "none";

export function OperatorSwitcher({ onBaskaHesap, kip, chip = "full", onOpen, open, onClose }: {
  chip?: OperatorChip;
  /** Profil menüsündeki satır pencereyi kendi açmaz: menü kapanır, pencere dışarıda (`chip="none"`) açılır. İçinde açılınca altta menünün
   *  başlığı ve X'i de kalıyordu (göz R1-32). */
  onOpen?: () => void;
  open?: boolean;
  onClose?: () => void;
  /** CH1: e-posta hesapları menüsünü aç (AppShell → `AccountMenu`) — "E-posta hesapları" bağlantısı onu çağırır. */
  onBaskaHesap?: () => void;
  /** Etkin arayüz profili (yalnız metin ve Ev Sahibi tek-kullanıcı sadeleştirmesi için; erişim kapısı DEĞİL). */
  kip?: Kip | null;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { session } = useAuth();
  const sessionEmail = session?.email ?? "";
  // Sağlayıcı yoksa (ör. AppShell'i tek başına render eden testler) çip HİÇ çizilmez —
  // uygulamayı çökertmek yerine görünmez olur. Kayıt yazan tüketiciler `useOperator` kullanır
  // ve orada sağlayıcı ZORUNLUDUR (bkz. OperatorContext).
  const ctx = useOperatorOptional();
  const [kendiAcik, setAcik] = useState(false);
  const acik = open ?? kendiAcik;
  const [ayrinti, setAyrinti] = useState(false);
  const [secili, setSecili] = useState<string>("");
  const [pin, setPin] = useState("");
  const [ad, setAd] = useState("");
  const [kayitKipi, setKayitKipi] = useState(false);
  // PIN DEĞİŞTİRME (2026-08-09): e-posta zaten kayıtlıysa backend mevcut PIN'i ister.
  const [eskiPin, setEskiPin] = useState("");
  const [eskiPinGerek, setEskiPinGerek] = useState(false);
  const [hata, setHata] = useState("");
  const [mesgul, setMesgul] = useState(false);

  const TERIM = terimler(t);
  // Verilmeyince (not penceresi) etkin profil: araştırmada "hekim" yazmaz (2.4.5 #47).
  const profil = kip ?? activeProfile();
  const terim = TERIM[(profil && profil in TERIM ? profil : "veterinarian") as Kip];
  // ⚠️ 2-B B2B-1: bağımlılık `ctx` DEĞİL, kararlı `refresh`. `refresh` her çağrıda yeni bir liste kurar → bağlam değeri
  // değişir → `[acik, ctx]` effect'i yeniden koşup yine `refresh` çağırıyordu: pencere açıkken `/operators` istek fırtınası
  // (ölçüldü: 5 ms ağ gecikmesiyle saniyede 30). Kapı: __tests__/OperatorSwitcher.B2B1.requestStorm.web.test.tsx.
  const yenile = ctx?.refresh;
  useEffect(() => { if (acik) void yenile?.(); }, [acik, yenile]);

  const kapat = useCallback(() => {
    setAcik(false); setPin(""); setHata(""); setSecili(""); setKayitKipi(false);
    setEskiPin(""); setEskiPinGerek(false); setAyrinti(false);
    onClose?.();
  }, [onClose]);

  // DA-35 (K-d53): telefonda sürüş başlayınca pencere kapanır — kabuğun ACİL DURDUR'u altında kalmasın.
  const cizilir = useCloseDialogOnDrive(acik, kapat);

  const gecisYap = useCallback(async () => {
    /* istanbul ignore if -- ULASILAMAZ: Geçiş düğmesi PIN eksik ya da operatör seçilmemişken pasif (gecisPasif) */
    if (pin.length !== PIN_UZUNLUK || !secili) return;
    setMesgul(true); setHata("");
    const r = await ctx!.switchTo(secili, pin);
    setMesgul(false);
    if (r.ok) { kapat(); return; }
    setPin("");
    // ⚠️ Kilitliyken "PIN hatalı" DEME: kullanıcı boşuna denemeye devam eder.
    setHata(r.error === "locked"
      ? t("hesap.operator.cokHataliKilitli", { tekil: terim.tekil })
      : r.error === "net" ? t("hesap.operator.cihazaUlasilamadi") : t("hesap.operator.pinHatali"));
  }, [pin, secili, ctx, kapat, terim.tekil, t]);

  const kaydet = useCallback(async () => {
    /* istanbul ignore if -- ULASILAMAZ: Kaydol düğmesi PIN eksik ya da ad boşken pasif (kaydolPasif) */
    if (pin.length !== PIN_UZUNLUK || !ad.trim()) return;
    /* istanbul ignore if -- ULASILAMAZ: Kaydol düğmesi eski PIN gerekip eksikken pasif (kaydolPasif) */
    if (eskiPinGerek && eskiPin.length !== PIN_UZUNLUK) return;
    setMesgul(true); setHata("");
    const r = await ctx!.enroll(ad.trim(), pin, eskiPin);
    setMesgul(false);
    if (r.ok) { kapat(); return; }
    if (r.error === "need_old_pin") {
      // ⚠️ 2026-08-09: e-posta zaten kayıtlı. Bu bir hata değil, PIN DEĞİŞTİRME akışıdır —
      // sahipliği kanıtlamak için mevcut PIN istenir (bkz. auth_db.enroll_operator).
      // Mevcut PIN gönderilmişse sunucunun aynı yanıtı "PIN yanlış" demektir (2.4.5 #43): yeni PIN yazılı kalır, yalnız yanlış olan silinir.
      setEskiPinGerek(true); setEskiPin("");
      setHata(eskiPin ? t("hesap.operator.mevcutPinHatali") : t("hesap.operator.zatenKayitli"));
      return;
    }
    if (r.error === "locked") {
      setEskiPin("");
      setHata(t("hesap.operator.cokHataliKilitli", { tekil: terim.tekil }));
      return;
    }
    setPin("");
    setHata(r.error === "net" ? t("hesap.operator.cihazaUlasilamadi") : t("hesap.operator.kayitYapilamadi"));
  }, [pin, ad, eskiPin, eskiPinGerek, ctx, kapat, terim.tekil, t]);

  if (!ctx) return null;
  const { operators, active, multiUser, lock, kimlikDbOkunamiyor } = ctx;
  // Y113: kimlik veritabanı okunamıyorsa çip "Hekim seçin" DEMEZ (liste okunamıyor, seçmek imkânsız) — arızayı adlandırır;
  // dokununca açılan pencere arızayı ve çareyi tam metinle söyler.
  const etiket = active?.display_name
    || (kimlikDbOkunamiyor ? t("hesap.operator.kimlikDbOkunamiyor") : (multiUser ? terim.secin : sessionEmail));
  // SG.G7: Ev Sahibi + tek kullanıcılı cihaz → pencere yalnız hesap bilgisi (çok-hekimli klinik kavramı gösterilmez). Cihazda
  // kayıtlı operatör VARSA (çok kullanıcılı kip) tam pencere kalır: yazma yolları seçili kişi ister (Y103 / Y110 / Y116).
  const yalnizHesap = kip === "pet_owner" && !multiUser && !active && !kimlikDbOkunamiyor;
  const dakika = Math.round(AUTO_LOCK_MS / 60000);
  // BG15: oturumdaki hesap bu cihazda kayıtlıysa yol "Bu cihaza kaydol" değil "PIN değiştir"dir. Liste sonradan gelebilir → her çizimde bakılır.
  const benimKaydim = operators.find((o) => o.email.toLowerCase() === session?.email?.toLowerCase());
  // SG.G7: pasif düğmenin NEDENİ (etiket gerçeği söylesin) — gösterilen ile `disabled` AYNI koşullardan.
  const gecisPasif = mesgul || !secili || pin.length !== PIN_UZUNLUK;
  const kaydolPasif = mesgul || !ad.trim() || pin.length !== PIN_UZUNLUK || (eskiPinGerek && eskiPin.length !== PIN_UZUNLUK);
  const pasifNedeni = mesgul ? "" : kayitKipi
    ? (!ad.trim() ? t("hesap.operator.pasifAdPin")
      : (eskiPinGerek && eskiPin.length !== PIN_UZUNLUK) ? t("hesap.operator.pasifMevcutPin")
      : pin.length !== PIN_UZUNLUK ? t("hesap.operator.pasifPinBelirle") : "")
    : (operators.length === 0 ? (kimlikDbOkunamiyor ? "" : t("hesap.operator.pasifKayitliYok"))
      : !secili ? t("hesap.operator.pasifListedenSec", { tekil: terim.tekil })
      : pin.length !== PIN_UZUNLUK ? t("hesap.operator.pasifPinGir") : "");

  // Kayıt yazan işlemler seçili kişi ister: kimse seçili değilken çip uyarı renginde (tek kullanıcılı cihazda e-posta uyarı değildir).
  const secilmeli = !active && (multiUser || kimlikDbOkunamiyor);
  const renk = secilmeli ? colors.warn : colors.textSecondary;
  const windowName = t("hesap.operator.baslikDegistir", { baslik: terim.baslik });
  const baslik = kayitKipi
    ? (eskiPinGerek ? t("hesap.operator.pinDegistir") : t("hesap.operator.buCihazaKaydol"))
    : yalnizHesap ? t("hesap.operator.hesap") : windowName;
  const listeyeDon = () => { setAyrinti(false); setKayitKipi(false); setPin(""); setHata(""); setEskiPin(""); setEskiPinGerek(false); };
  const kayitAc = () => {
    setKayitKipi(true); setPin(""); setHata(""); setEskiPin(""); setEskiPinGerek(!!benimKaydim);
    if (benimKaydim) setAd(benimKaydim.display_name);
  };
  const hesaplariAc = () => { kapat(); onBaskaHesap?.(); };
  const wide = chip === "row" || chip === "line";
  // Menüde e-posta bir üstteki «E-posta hesapları» satırında yazar: bu satır e-postayı yinelemez, açtığı pencerenin adını söyler; pencere yalnız
  // hesabı gösterecekse hiç çizilmez (göz R1-31).
  const nameless = chip === "row" && !active && !multiUser && !kimlikDbOkunamiyor;
  const rakam = (v: string) => v.replace(/\D/g, "").slice(0, PIN_UZUNLUK);

  return (
    <>
      {chip === "none" || (nameless && yalnizHesap) ? null : (
      <Pressable style={wide ? s.row : s.chip} testID="operator-cipi" onPress={onOpen ?? (() => setAcik(true))}
        accessibilityRole="button"
        accessibilityLabel={active ? t("hesap.operator.aktifOperatorEtiketi", { tekil: terim.tekil, display_name: active.display_name })
          : kimlikDbOkunamiyor ? t("hesap.operator.kimlikDbEtiketi") : nameless ? windowName : terim.sec}>
        <User color={renk} size={s.icon.width} />
        {chip === "icon" ? null : (
          <Text style={[wide ? s.rowText : s.chipText, secilmeli && s.chipWarn]} numberOfLines={chip === "row" ? undefined : 1}>
            {chip === "account" ? t("hesap.operator.hesap") : nameless ? windowName : etiket}
          </Text>
        )}
      </Pressable>
      )}

      <ScrollableModalCard
        visible={cizilir}
        onRequestClose={kapat}
        title={baslik}
        icon={<Users />}
        align="auto"
        testID="operator-penceresi"
        footer={(
          <ModalActions>
            <Button variant="secondary" size="lg" label={t("ortak.kapat")} onPress={kapat} />
            {yalnizHesap ? (
              onBaskaHesap ? <Button label={t("kabuk.profil.epostaHesaplari")} accessibilityLabel={t("kabuk.profil.epostaHesaplari")} icon={<Mail />} onPress={hesaplariAc} /> : null
            ) : kayitKipi ? (
              <Button label={mesgul ? t("hesap.operator.kaydediliyor") : eskiPinGerek ? t("hesap.operator.pinDegistir") : t("hesap.operator.kaydol")}
                accessibilityLabel={eskiPinGerek ? t("hesap.operator.pinDegistirEtiketi") : t("hesap.operator.kaydol")}
                disabled={kaydolPasif} onPress={kaydet} />
            ) : (
              <Button label={mesgul ? t("hesap.operator.dogrulaniyor") : t("hesap.operator.gecisYap")} icon={<ArrowRightLeft />}
                accessibilityLabel={t("hesap.operator.gecisYapEtiketi")} disabled={gecisPasif} onPress={gecisYap} />
            )}
          </ModalActions>
        )}
      >
        {/* Kaydolmanın iki önemli sonucu kısa; gerisi «Ayrıntı»da: yedi satırlık tek parça okunmadan geçiliyordu (göz R1-25). */}
        {kayitKipi && !eskiPinGerek ? (
          <>
            <InfoLine text={t("hesap.operator.kayitSonucAd", { email: sessionEmail })} />
            <InfoLine text={t("hesap.operator.kayitSonucListe", { tekil: terim.tekil })} />
            <View style={s.links}>
              <Button variant="link" size="sm" icon={ayrinti ? <ChevronDown /> : <ChevronRight />} label={t("ortak.hata.ayrinti")} expanded={ayrinti}
                onPress={() => setAyrinti((a) => !a)} testID="operator-ayrinti" />
            </View>
          </>
        ) : null}
        {kayitKipi && !eskiPinGerek && !ayrinti ? null : <Text style={s.note} testID="operator-aciklama">
          {yalnizHesap
            ? `${session?.email ? t("hesap.operator.girisYapilanHesap", { email: session.email }) : ""}${t("hesap.operator.baskaHesapAciklama")}`
            : !kayitKipi ? t("hesap.operator.ortakKullanimAciklama", { cogul: terim.cogul })
            : eskiPinGerek ? t("hesap.operator.pinDegistirAciklama", { email: sessionEmail })
            : t("hesap.operator.kayitAciklama", { email: sessionEmail, cogulIle: terim.cogulIle, cogul: terim.cogul, tekil: terim.tekil, kayit: terim.kayit, dakika })}
        </Text>}

        {yalnizHesap ? null : kayitKipi ? (
          <>
            <TextField label={t("hesap.operator.gorunenAd")} value={ad} onChangeText={setAd} placeholder={t("hesap.operator.gorunenAdYer")} />
            {eskiPinGerek ? (
              <TextField label={t("hesap.operator.mevcutPin")} value={eskiPin} onChangeText={(v) => setEskiPin(rakam(v))} icon={<Lock />}
                placeholder={t("hesap.operator.mevcutPinYer")} keyboardType="number-pad" secureTextEntry maxLength={PIN_UZUNLUK} />
            ) : null}
          </>
        ) : (
          <>
            {/* Y113: kimlik DB'si okunamıyorsa "kayıtlı operatör yok" DENMEZ — arıza + çare. */}
            {kimlikDbOkunamiyor ? <Text style={s.warn} accessibilityRole="alert">{kimlikDbOkunamiyorMetni()}</Text>
              : operators.length === 0 ? <Text style={s.note}>{t("hesap.operator.kayitliYok", { tekil: terim.tekil })}</Text> : null}
            {operators.length > 0 ? (
              <View style={s.list}>
                <List>
                  {operators.map((o) => {
                    const kisi = o.display_name || o.email;
                    const etkin = o.email === active?.email;
                    return (
                      <ListRow
                        key={o.email}
                        title={kisi}
                        subtitle={etkin ? t("hesap.operator.buCihazdaEtkin") : t("hesap.operator.kayitliKisi", { tekil: terim.tekil })}
                        icon={<User />}
                        selected={secili === o.email}
                        onPress={() => { setSecili(o.email); setPin(""); setHata(""); }}
                        accessibilityLabel={t("hesap.operator.secEtiketi", { ad: kisi })}
                        meta={o.locked ? <Badge tone="danger" icon={<Lock />} label={t("hesap.operator.kilitli")} />
                          : etkin ? <Badge tone="good" icon={<Check />} label={t("hesap.operator.etkin")} /> : undefined}
                      />
                    );
                  })}
                </List>
              </View>
            ) : null}
          </>
        )}

        {!yalnizHesap && (secili || kayitKipi) ? (
          <TextField label={eskiPinGerek ? t("hesap.operator.yeniPin") : t("hesap.operator.pin")} value={pin} onChangeText={(v) => setPin(rakam(v))} icon={<Lock />}
            placeholder={eskiPinGerek ? t("hesap.operator.yeniPinYer") : t("hesap.operator.pinYer")}
            keyboardType="number-pad" secureTextEntry maxLength={PIN_UZUNLUK} />
        ) : null}

        {hata ? <Text style={s.error} accessibilityRole="alert">{hata}</Text> : null}
        {/* SG.G7: pasif düğmenin NEDENİ — düğme basılmıyorsa neden basılmadığı söylenir. */}
        {!yalnizHesap && pasifNedeni ? <Text style={s.note} testID="operator-pasif-nedeni">{pasifNedeni}</Text> : null}

        {yalnizHesap ? null : (
          <View style={s.links}>
            {!kayitKipi && onBaskaHesap ? (
              <Button variant="link" size="sm" icon={<Mail />} label={t("hesap.operator.epostaHesaplariDegistirEkle")}
                accessibilityLabel={t("kabuk.profil.epostaHesaplari")} onPress={hesaplariAc} />
            ) : null}
            {kayitKipi ? <Button variant="link" size="sm" label={t("hesap.operator.listeyeDon")} accessibilityLabel={t("hesap.operator.listeyeDonEtiketi")} onPress={listeyeDon} />
              : benimKaydim ? <Button variant="link" size="sm" icon={<KeyRound />} label={t("hesap.operator.pinDegistir")} accessibilityLabel={t("hesap.operator.pinDegistirEtiketi")} onPress={kayitAc} />
              : <Button variant="link" size="sm" icon={<UserPlus />} label={t("hesap.operator.buCihazaKaydol")} accessibilityLabel={t("hesap.operator.buCihazaKaydol")} onPress={kayitAc} />}
            {active ? (
              <Button variant="link" size="sm" icon={<LogOut />} label={t("hesap.operator.kilitle")} accessibilityLabel={t("hesap.operator.kilitleEtiketi")}
                onPress={() => { lock(); kapat(); }} />
            ) : null}
          </View>
        )}
      </ScrollableModalCard>
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // K6 (koordinatör 22-12, E:G5b-5): çip başlıktaki öteki dokunulabilirler gibi en az dokunma hedefi.
    chip: { flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: d.space.sm, minWidth: d.control.min, minHeight: d.control.min, maxWidth: d.layout.side * 0.65, paddingHorizontal: d.space.sm, borderRadius: radius.control },
    icon: { width: d.control.icon },
    chipText: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small + 1 },
    chipWarn: { color: colors.warn },
    // TE-14 (g): satırın genişliğini AŞMAZ, ad "…" ile kısalır.
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.input, maxWidth: "100%", flexShrink: 1, paddingHorizontal: d.space.lg },
    rowText: { flexShrink: 1, color: colors.text, fontSize: d.type.body },
    note: { color: colors.textSecondary, fontSize: d.type.body },
    warn: { color: colors.warn, fontSize: d.type.body },
    error: { color: colors.dangerText, fontSize: d.type.body },
    list: { marginHorizontal: -d.layout.pad },
    links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: d.space.sm, marginHorizontal: -d.space.sm },
  });

// Author: mertaygn, cglrgrkn
/**
 * UX-020 (LİSTE-243-TAMAM, E:G5b-5 — BİLEŞEN; ilk açılış sırasına bağlanması A:G8.1, "ilk açılış sırası TEK yerde") — klinik adı ve hekimin
 * kendi adı yalnız Ayarlar › Hesap'taki küçük "Düzenle"nin içindeydi; ilk açılışta hiç sorulmuyordu. Bu kart ilk girişte TEK ekranda
 * "Adınız · Kliniğinizin adı" (araştırmada "Kurumunuz") sorar; ATLANABİLİR ("Şimdi değil" bir daha sormaz). Ev Sahibi'ne sorulmaz.
 * Kayıt yalnız ilgili alanları yazar (Supabase user_metadata birleştirir — öteki profil alanları SİLİNMEZ; Ayarlar'daki düzenlemeyle aynı
 * hesap alanları: first_name / last_name / full_name / clinic_name | institution). INC-E-34 (3) (E-G5b-5-3): ad alanları YALNIZ ad ön
 * doldurulandan farklıysa yazılır — `adiBol` son sözcüğü soyad sayar; Ayarlar'da ayrı girilmiş birleşik soyad ("Kaya Demir") yalnız klinik
 * yazıldı diye bölünüp bozulmasın. Yazılacak bir şey yoksa sunucuya gidilmez, kart kapanır.
 * Bağlayan için: `adKlinikSorulsunMu(profil, kip, atlandi)` + `adKlinikAtlandiMi()` + `<IlkGirisAdKlinik onBitti={…} />`.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { useAcikForm } from "@/ogretici/acikForm";
import { updateProfile } from "@/services/supabaseAuth";
import type { UserMode } from "@/context/UserModeContext";

/** "Şimdi değil" kalıcı işareti (cihaz başına; hesap değişse de bir kez sorulmuş sayılır). */
export const AD_KLINIK_ATLANDI_ANAHTARI = "@pemf_ilk_giris_ad_klinik_atlandi";

export type ProfilAlanlari = { first_name?: string; last_name?: string; full_name?: string; clinic_name?: string; institution?: string };

/** İlk girişte sorulsun mu: veteriner (ad + klinik) / araştırma (ad + kurum) eksikse ve "Şimdi değil" denmemişse. Ev Sahibi'ne HİÇ. */
export function adKlinikSorulsunMu(profil: ProfilAlanlari | null | undefined, kip: UserMode, atlandi: boolean): boolean {
  if (atlandi || (kip !== "veterinarian" && kip !== "researcher")) return false;
  const p = profil ?? {};
  const ad = (p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ")).trim();
  const kurum = (kip === "veterinarian" ? p.clinic_name : p.institution)?.trim();
  return !ad || !kurum;
}

/** "Şimdi değil" denmiş mi (okunamazsa sorulmuş SAYILMAZ — en kötü bir kez daha sorar). */
export async function adKlinikAtlandiMi(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(AD_KLINIK_ATLANDI_ANAHTARI)) === "1";
  } catch {
    return false;
  }
}

/** "Ada Nur Demir" → ad "Ada Nur", soyad "Demir" (tek sözcük → yalnız ad). */
export function adiBol(tam: string): { first_name: string; last_name: string } {
  const p = tam.trim().split(/\s+/).filter(Boolean);
  return p.length <= 1 ? { first_name: p[0] ?? "", last_name: "" } : { first_name: p.slice(0, -1).join(" "), last_name: p[p.length - 1] };
}

/** Karşılaştırma / kayıt biçimi: baş-son boşluk atılır, iç boşluklar teke iner. */
const tekBosluk = (s: string): string => s.trim().replace(/\s+/g, " ");

export function IlkGirisAdKlinik({ kip, profil, onBitti }: { kip: UserMode; profil?: ProfilAlanlari | null; onBitti: () => void }) {
  const { t } = useTranslation();
  const arastirma = kip === "researcher";
  const p = profil ?? {};
  const profilAdi = tekBosluk(p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" "));
  const profilKurumu = ((arastirma ? p.institution : p.clinic_name) ?? "").trim();
  // Ön doldurulan ad (değişip değişmediği buna göre — INC-E-34 (3)).
  const [adBaslangic, setAdBaslangic] = useState(profilAdi);
  const [ad, setAd] = useState(profilAdi);
  const [kurum, setKurum] = useState(profilKurumu);
  // INC-A-46 (Y686, R4a13-VG-2 · GEÇ GELEN VERİ): profil kart çizildikten SONRA gelirse (oturum geç dolar / USER_UPDATED) ön doldurma ve
  // "ad değişmediyse yazma" tabanı YENİDEN hesaplanır — kullanıcının elle yazdığı kutu ezilmez.
  const adElle = useRef(false);
  const kurumElle = useRef(false);
  useEffect(() => {
    setAdBaslangic(profilAdi);
    if (!adElle.current) setAd(profilAdi);
  }, [profilAdi]);
  useEffect(() => {
    if (!kurumElle.current) setKurum(profilKurumu);
  }, [profilKurumu]);
  useAcikForm(ad !== profilAdi || kurum !== profilKurumu); // DA-34: yazılan ad / klinik tanıtımla sorulmadan silinmez
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState("");
  // PUI-7 a: ad kutusunda "İleri" klinik / kurum kutusuna geçer (Android'de odak JS'ten yönetilmezse klavye kapanıyordu).
  const kurumKutusu = useRef<TextInput>(null);

  const kaydet = async () => {
    if (!ad.trim()) {
      setHata(t("ayarlar.ilkGiris.adBos"));
      return;
    }
    const meta: Record<string, string> = tekBosluk(ad) !== adBaslangic ? { ...adiBol(ad), full_name: tekBosluk(ad) } : {};
    if (kurum.trim()) meta[arastirma ? "institution" : "clinic_name"] = kurum.trim();
    if (!Object.keys(meta).length) {
      onBitti(); // yazılacak değişiklik yok
      return;
    }
    setMesgul(true);
    setHata("");
    const r = await updateProfile(meta);
    setMesgul(false);
    if (r.ok) onBitti();
    else setHata(r.error || t("ayarlar.hesap.guncellenemedi"));
  };

  const atla = async () => {
    try {
      await AsyncStorage.setItem(AD_KLINIK_ATLANDI_ANAHTARI, "1");
    } catch {
      /* yazılamazsa bir kez daha sorulur — engel değil */
    }
    onBitti();
  };

  return (
    <Card style={styles.kart}>
      <Text style={styles.baslik}>{(arastirma ? t("ayarlar.ilkGiris.baslikArastirma") : t("ayarlar.ilkGiris.baslik"))}</Text>
      {/* INC-E-34 (3) (PUI-5 / BK-2): yol Ayarlar'daki GERÇEK bölüm adını söyler ("Hesap ve klinik" / "Hesap ve kurum" — B5 bölüm etiketi). */}
      <Text style={styles.aciklama}>
        {t("ayarlar.ilkGiris.aciklama", { bolum: arastirma ? t("ayarlar.bolum.hesapKurum") : t("ayarlar.bolum.hesapKlinik") })}
      </Text>
      <Text style={styles.etiket}>{t("ayarlar.ilkGiris.adEtiketi")}</Text>
      <TextInput style={styles.giris} value={ad} accessibilityLabel={t("ayarlar.ilkGiris.adEtiketi")}
        // BG74: yazmaya başlayınca eski uyarı kalkar ("Adınızı yazın…" yazılmış adın altında kırmızı duruyordu).
        onChangeText={(v) => { adElle.current = true; setAd(v); setHata(""); }}
        placeholder={t("ayarlar.ilkGiris.adYer")} placeholderTextColor={colors.textSubtle} returnKeyType="next"
        submitBehavior="submit" onSubmitEditing={() => kurumKutusu.current?.focus()} />
      <Text style={styles.etiket}>{(arastirma ? t("ayarlar.ilkGiris.kurumEtiketi") : t("ayarlar.ilkGiris.klinikEtiketi"))}</Text>
      <TextInput ref={kurumKutusu} style={styles.giris} value={kurum} onChangeText={(v) => { kurumElle.current = true; setKurum(v); }}
        accessibilityLabel={(arastirma ? t("ayarlar.ilkGiris.kurumEtiketi") : t("ayarlar.ilkGiris.klinikEtiketi"))}
        placeholder={(arastirma ? t("ayarlar.hesap.kurumOrnek") : t("ayarlar.hesap.klinikAdi"))} placeholderTextColor={colors.textSubtle}
        returnKeyType="done" onSubmitEditing={() => void kaydet()} />
      {hata ? <Text style={styles.hata} testID="ilk-giris-hata">{hata}</Text> : null}
      <View style={styles.satir}>
        <TouchableOpacity style={styles.birincil} onPress={() => void kaydet()} disabled={mesgul} testID="ilk-giris-kaydet"
          accessibilityRole="button" accessibilityLabel={t("ayarlar.kaydet")}>
          <Text style={styles.birincilMetin}>{mesgul ? t("ayarlar.kaydediliyor") : t("ayarlar.kaydet")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.ikincil} onPress={() => void atla()} disabled={mesgul} testID="ilk-giris-atla"
          accessibilityRole="button" accessibilityLabel={t("ayarlar.ilkGiris.simdiDegil")}>
          <Text style={styles.ikincilMetin}>{t("ayarlar.ilkGiris.simdiDegil")}</Text>
        </TouchableOpacity>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  kart: { gap: spacing.sm, width: "100%", maxWidth: 520, alignSelf: "center" },
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  aciklama: { color: colors.textMuted, fontSize: typography.body },
  etiket: { color: colors.textSubtle, fontSize: typography.small, fontWeight: "600", marginTop: spacing.xs },
  giris: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: touch.min,
    fontSize: typography.body, backgroundColor: colors.bgAlt, color: colors.text,
  },
  hata: { color: colors.danger, fontSize: typography.small },
  satir: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm, flexWrap: "wrap" },
  birincil: { minHeight: touch.min, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primary, justifyContent: "center" },
  birincilMetin: { color: colors.white, fontWeight: "800", fontSize: typography.body },
  ikincil: { minHeight: touch.min, paddingHorizontal: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  ikincilMetin: { color: colors.textMuted, fontWeight: "700", fontSize: typography.body },
});

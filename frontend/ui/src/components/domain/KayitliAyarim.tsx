// Author: mertaygn, cglrgrkn
/**
 * SHP-24 (Y554 / Y557 · R243 B:G7b) — Kontrol'ün "Kayıtlı ayarım" sekmesi: kullanıcı Manuel sekmesindeki ayarı KENDİ adıyla kaydeder,
 * sonra yükler. YÜKLEME ≠ BAŞLATMA: bu bileşen seans / bobin / sürüş kipi ucu ÇAĞIRMAZ; yüklenen değerler Manuel sekmesine yazılır,
 * orada görünür, seansı kullanıcı oradaki Başlat'la başlatır (hasta / bağlantı / ACİL DURDUR kapıları orada, AYNEN).
 * Hazır tedavi önerisi / tıbbi ad uygulamadan gelmez; ad kutusu hayvan adı yazılmamasını söyler (INC-E-4 — ad serbest metin).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { platformConfirm } from "@/services/apiClient";
import {
  ayariTopla, bobinListesi, sablonApi,
  type GecersizDeger, type KartMetinleri, type ManuelGirdisi, type Sablon, type SablonAyari, type SablonHatasi,
} from "@/services/seansSablonlari";
import { colors, radius, rs, spacing, touch, typography } from "@/theme/tokens";

/** Ayarın değerleri: ilk satır özet, kart değerleri farklıysa altında bobin satırları (görünmeyen değerle kayıt / yükleme olmaz). */
const ayarSatirlari = (t: TFunction, ayar: SablonAyari): string[] => [
  t("kontrol.sablon.ozet", { hz: ayar.frequency, duty: ayar.duty, faz: ayar.phase, dk: ayar.duration_minutes, liste: bobinListesi(ayar.coil_ids) }),
  ...ayar.bobin_parametreleri.map((b) =>
    t("kontrol.sablon.bobinSatiri", { id: b.coil_id, hz: b.frequency, duty: b.duty, faz: b.phase, dk: b.duration_minutes ?? ayar.duration_minutes })),
];

function AyarOzeti({ ayar }: { ayar: SablonAyari }) {
  const { t } = useTranslation();
  return (
    <View>
      {ayarSatirlari(t, ayar).map((satir, i) => <Text key={satir} style={i === 0 ? styles.deger : styles.ipucu}>{satir}</Text>)}
    </View>
  );
}

function hataMetni(t: TFunction, hata: SablonHatasi, azami: number): string {
  switch (hata) {
    case "sinirDolu": return t("kontrol.sablon.hata.sinirDolu", { azami });
    case "adKullaniliyor": return t("kontrol.sablon.hata.adKullaniliyor");
    case "adGecersiz": return t("kontrol.sablon.hata.adGecersiz");
    case "sablonYok": return t("kontrol.sablon.hata.sablonYok");
    case "yazilamadi": return t("kontrol.sablon.hata.yazilamadi");
    case "okunamadi": return t("kontrol.sablon.hata.okunamadi");
    case "baglanti": return t("kontrol.sablon.hata.baglanti");
    case "genel": return t("kontrol.sablon.hata.genel");
  }
}

/** INC-D-75 (6): "0" faz alanında da yazar → geçersiz değerin alanı ve bobin kartı ekrandaki adıyla söylenir. */
function gecersizMetni(t: TFunction, { ham, alan, bobin }: GecersizDeger): string {
  const ad = {
    freq: t("kontrol.panel.frekansHz"), duty: t("kontrol.panel.dutyYuzde"), phase: t("kontrol.panel.fazDerece"), duration: t("kontrol.panel.sureDk"),
  }[alan];
  const metin = bobin === null ? t("kontrol.sablon.gecersiz", { ham, alan: ad }) : t("kontrol.sablon.gecersizBobin", { ham, alan: ad, id: bobin });
  return alan === "duration" ? `${metin} ${t("kontrol.ekran.sureOlmaz")}` : metin; // BG78: "0,5" okunur ama olmaz — neden yazılır
}

function Dugme({ metin, etiket, onPress, pasif = false, birincil = false, testID }: {
  metin: string; etiket?: string; onPress: () => void; pasif?: boolean; birincil?: boolean; testID: string;
}) {
  return (
    <TouchableOpacity style={[styles.dugme, birincil && styles.dugmeBirincil, pasif && styles.pasif]} onPress={onPress} disabled={pasif}
      accessibilityRole="button" accessibilityLabel={etiket ?? metin} accessibilityState={{ disabled: pasif }} testID={testID}>
      <Text style={[styles.dugmeMetni, birincil && styles.dugmeMetniBirincil]}>{metin}</Text>
    </TouchableOpacity>
  );
}

export function KayitliAyarim({ manuel, kartlariAl, seansSuruyor, baglantiYok, onYukle, research }: {
  /** Manuel sekmesinin üst satırı + seçili görünür bobinler + bilinen sürüş kipi. */
  manuel: Omit<ManuelGirdisi, "kartlar">;
  /** Bobin kartlarının son giriş metinleri (sekme açılırken bir kez okunur — bu sekme açıkken kartlar çizili değildir, değişmez). */
  kartlariAl: () => Record<number, KartMetinleri>;
  seansSuruyor: boolean;
  baglantiYok: boolean;
  onYukle: (sablon: Sablon) => void;
  /** BG61: araştırmada ipucu "hasta / sahip" demez. */
  research: boolean;
}) {
  const { t } = useTranslation();
  const nameHint = research ? t("kontrol.sablon.adIpucuArastirma") : t("kontrol.sablon.adIpucu");
  const [kartlar] = useState(kartlariAl);
  const [liste, setListe] = useState<Sablon[] | null>(null);
  const [azami, setAzami] = useState(0);
  const [listeHatasi, setListeHatasi] = useState<SablonHatasi | null>(null);
  const [islemHatasi, setIslemHatasi] = useState<SablonHatasi | null>(null);
  const [bilgi, setBilgi] = useState("");
  const [ad, setAd] = useState("");
  const [duzenlenen, setDuzenlenen] = useState<{ kimlik: string; ad: string } | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const takiliRef = useRef(true);
  const siraRef = useRef(0);
  // Yükleme yanıtı beklerken başlayan seans (başka cihaz) — değerler çalışan seansın "Parametreleri Uygula" kaynağına yazılmaz.
  const seansRef = useRef(seansSuruyor);
  useEffect(() => { seansRef.current = seansSuruyor; }, [seansSuruyor]);
  useEffect(() => { takiliRef.current = true; return () => { takiliRef.current = false; }; }, []);

  const listele = useCallback(async () => {
    const sira = ++siraRef.current;
    const r = await sablonApi.listele();
    if (!takiliRef.current || sira !== siraRef.current) return; // yalnız SON isteğin yanıtı
    setListeHatasi(r.tamam ? null : r.hata);
    if (r.tamam) { setListe(r.veri.sablonlar); setAzami(r.veri.azami); }
  }, []);
  // GEÇ GELEN VERİ: bağlantı yokken açılan sekme, bağlantı gelince listeyi yeniden ister (eski "ulaşılamadı" kalmaz).
  useEffect(() => {
    if (!baglantiYok) void listele();
  }, [baglantiYok, listele]);

  /** Tek işlem kuralı: ikinci dokunuş yutulur; hata metni eylem söyler; şablon başka cihazda silindiyse liste tazelenir. */
  const calistir = async <T,>(is: () => Promise<{ tamam: true; veri: T } | { tamam: false; hata: SablonHatasi }>, bitti: (veri: T) => void) => {
    setMesgul(true); setIslemHatasi(null); setBilgi("");
    const r = await is();
    if (!takiliRef.current) return;
    setMesgul(false);
    if (r.tamam) { bitti(r.veri); return; }
    setIslemHatasi(r.hata);
    if (r.hata === "sablonYok") void listele();
  };

  const hata = islemHatasi ?? listeHatasi;
  const toplanan = ayariTopla({ ...manuel, kartlar });
  const kaydet = (ayar: SablonAyari) => calistir(() => sablonApi.kaydet(ad.trim(), ayar), (v) => {
    setAd(""); setBilgi(t("kontrol.sablon.kaydedildi", { ad: v.sablon.ad }));
    void listele();
  });
  const yukle = (s: Sablon) => calistir(() => sablonApi.yukle(s.kimlik), (v) => { if (!seansRef.current) onYukle(v.sablon); });
  const adYaz = (d: { kimlik: string; ad: string }) => calistir(() => sablonApi.adDegistir(d.kimlik, d.ad.trim()), () => {
    setDuzenlenen(null);
    void listele();
  });
  /** DA-14: üzerine yazma geri alınamaz → onay, yazılacak bütün değerleri gösterir. */
  const uzerineYaz = async (s: Sablon, ayar: SablonAyari) => {
    const govde = t("kontrol.sablon.guncelleGovde", { ad: s.ad, degerler: ayarSatirlari(t, ayar).join("\n") });
    if (!(await platformConfirm(t("kontrol.sablon.guncelleBaslik"), govde, t("kontrol.sablon.guncelle")))) return;
    await calistir(() => sablonApi.ayarDegistir(s.kimlik, ayar), () => {
      setBilgi(t("kontrol.sablon.guncellendi", { ad: s.ad }));
      void listele();
    });
  };
  const sil = async (s: Sablon) => {
    if (!(await platformConfirm(t("kontrol.sablon.silBaslik"), t("kontrol.sablon.silGovde", { ad: s.ad }), t("ortak.sil"), { tehlikeli: true }))) return;
    await calistir(() => sablonApi.sil(s.kimlik), () => { void listele(); });
  };

  return (
    <View style={styles.kutu} testID="kontrol-sablon">
      <Text style={styles.baslik} accessibilityRole="header">{t("kontrol.sablon.baslik")}</Text>
      <Text style={styles.ipucu}>{t("kontrol.sablon.aciklama")}</Text>
      {seansSuruyor ? <Text style={styles.uyari} testID="sablon-seans-var">{t("kontrol.sablon.seansVar")}</Text> : null}

      {hata !== null ? (
        <View style={styles.hataKutusu} testID="sablon-hata" accessibilityLiveRegion="polite">
          <Text style={styles.hataMetni}>{hataMetni(t, hata, azami)}</Text>
          {listeHatasi !== null ? (
            <Dugme metin={t("kontrol.sablon.yenidenDene")} onPress={() => void listele()} testID="sablon-yeniden-dene" />
          ) : null}
        </View>
      ) : null}
      {bilgi ? <Text style={styles.bilgi} accessibilityLiveRegion="polite">{bilgi}</Text> : null}

      {/* INC-D-75 (5): bağlantı yokken istek gitmez → bitmeyen çark yerine nedeni (bağlantı gelince liste kendiliğinden istenir). */}
      {liste === null && listeHatasi === null && baglantiYok ? <Text style={styles.uyari}>{t("kontrol.sablon.baglantiYok")}</Text> : null}
      {liste === null && listeHatasi === null && !baglantiYok ? (
        <View style={styles.satir}><ActivityIndicator color={colors.primary} /><Text style={styles.ipucu}>{t("kontrol.sablon.aliniyor")}</Text></View>
      ) : null}
      {liste?.length === 0 ? <Text style={styles.ipucu} testID="sablon-bos">{t("kontrol.sablon.bos")}</Text> : null}
      {(liste ?? []).map((s) => (
        <View key={s.kimlik} style={styles.kart} testID={`sablon-${s.kimlik}`}>
          {duzenlenen?.kimlik === s.kimlik ? (
            <>
              <TextInput style={styles.girdi} value={duzenlenen.ad} onChangeText={(v) => setDuzenlenen({ kimlik: s.kimlik, ad: v })}
                maxLength={60} accessibilityLabel={t("kontrol.sablon.adEtiketi")} testID="sablon-yeni-ad" />
              <Text style={styles.ipucu}>{nameHint}</Text>
              <View style={styles.satir}>
                <Dugme birincil metin={t("kontrol.sablon.adDegistir")} pasif={mesgul || !duzenlenen.ad.trim()}
                  onPress={() => void adYaz(duzenlenen)} testID="sablon-ad-kaydet" />
                <Dugme metin={t("ortak.vazgec")} onPress={() => setDuzenlenen(null)} testID="sablon-ad-vazgec" />
              </View>
            </>
          ) : (
            <>
              <Text style={styles.ad}>{s.ad}</Text>
              <AyarOzeti ayar={s.ayar} />
              <View style={styles.satir}>
                <Dugme birincil metin={t("kontrol.sablon.yukle")} etiket={t("kontrol.sablon.yukleEtiketi", { ad: s.ad })}
                  pasif={mesgul || seansSuruyor} onPress={() => void yukle(s)} testID={`sablon-yukle-${s.kimlik}`} />
                <Dugme metin={t("kontrol.sablon.adDegistir")} etiket={t("kontrol.sablon.adDegistirEtiketi", { ad: s.ad })}
                  pasif={mesgul} onPress={() => setDuzenlenen({ kimlik: s.kimlik, ad: s.ad })} testID={`sablon-ad-${s.kimlik}`} />
                {toplanan.tamam ? (
                  <Dugme metin={t("kontrol.sablon.guncelle")} etiket={t("kontrol.sablon.guncelleEtiketi", { ad: s.ad })}
                    pasif={mesgul} onPress={() => void uzerineYaz(s, toplanan.ayar)} testID={`sablon-guncelle-${s.kimlik}`} />
                ) : null}
                <Dugme metin={t("ortak.sil")} etiket={t("kontrol.sablon.silEtiketi", { ad: s.ad })}
                  pasif={mesgul} onPress={() => void sil(s)} testID={`sablon-sil-${s.kimlik}`} />
              </View>
            </>
          )}
        </View>
      ))}

      <View style={styles.kart} testID="sablon-kaydet-karti">
        <Text style={styles.ad}>{t("kontrol.sablon.kaydetBaslik")}</Text>
        {toplanan.tamam ? (
          <>
            <Text style={styles.ipucu}>{t("kontrol.sablon.kaydedilecek")}</Text>
            <AyarOzeti ayar={toplanan.ayar} />
          </>
        ) : (
          <Text style={styles.uyari} testID="sablon-kaydedilemez">
            {toplanan.neden === "bobinYok" ? t("kontrol.sablon.bobinYok") : gecersizMetni(t, toplanan)}
          </Text>
        )}
        <TextInput style={styles.girdi} value={ad} onChangeText={setAd} maxLength={60}
          placeholder={research ? t("kontrol.sablon.adYerArastirma") : t("kontrol.sablon.adYer")}
          placeholderTextColor={colors.textSubtle} accessibilityLabel={t("kontrol.sablon.adEtiketi")} testID="sablon-ad" />
        <Text style={styles.ipucu}>{nameHint}</Text>
        <Dugme birincil metin={t("kontrol.sablon.kaydet")} pasif={mesgul || !toplanan.tamam || !ad.trim()}
          onPress={() => void kaydet((toplanan as { ayar: SablonAyari }).ayar)} testID="sablon-kaydet" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  kutu: { gap: spacing.md },
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "700" },
  kart: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  ad: { color: colors.text, fontSize: typography.body, fontWeight: "700" },
  deger: { color: colors.text, fontSize: typography.body },
  ipucu: { color: colors.textMuted, fontSize: typography.small },
  uyari: { color: colors.warning, fontSize: typography.small },
  bilgi: { color: colors.success, fontSize: typography.small, fontWeight: "700" },
  hataKutusu: { borderWidth: 1, borderColor: colors.danger, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
  hataMetni: { color: colors.text, fontSize: typography.small, fontWeight: "600" },
  satir: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  girdi: {
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, color: colors.text,
    paddingHorizontal: spacing.md, paddingVertical: rs(8), fontSize: typography.body, minHeight: touch.min,
  },
  dugme: {
    minHeight: touch.min, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing.md, paddingVertical: rs(8),
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  dugmeBirincil: { backgroundColor: colors.primary, borderColor: colors.primary },
  dugmeMetni: { color: colors.text, fontSize: typography.small, fontWeight: "700" },
  dugmeMetniBirincil: { color: colors.bg }, // açık mavi üstünde beyaz 3,3:1 kalıyordu
  pasif: { opacity: 0.45 },
});

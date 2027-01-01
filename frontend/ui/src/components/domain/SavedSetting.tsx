// Author: mertaygn, cglrgrkn
/**
 * SHP-24 (Y554 / Y557 · R243 B:G7b) — Kontrol'ün "Kayıtlı ayarım" sekmesi: kullanıcı Manuel sekmesindeki ayarı KENDİ adıyla kaydeder,
 * sonra yükler. YÜKLEME ≠ BAŞLATMA: bu bileşen seans / bobin / sürüş kipi ucu ÇAĞIRMAZ; yüklenen değerler Manuel sekmesine yazılır,
 * orada görünür, seansı kullanıcı oradaki Başlat'la başlatır (hasta / bağlantı / ACİL DURDUR kapıları orada, AYNEN).
 * Hazır tedavi önerisi / tıbbi ad uygulamadan gelmez; ad kutusu hayvan adı yazılmamasını söyler (INC-E-4 — ad serbest metin).
 *
 * İki parça döner (tasarım s. 26): `list` ana sütunda, `save` sağda. Kanca ekranın kendisindedir (parçalar iki ayrı sütunda); sekme her
 * açıldığında baştan başlar, kapanınca bekleyen yanıt yok sayılır.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { EllipsisVertical, RefreshCw, Save, Star, Upload } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { InfoLine } from "@/components/ui/InfoLine";
import { List, ListSkeleton } from "@/components/ui/ListRow";
import { LockReason } from "@/components/ui/LockReason";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { TextField } from "@/components/ui/TextField";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { platformConfirm } from "@/services/apiClient";
import {
  ayariTopla, bobinListesi, sablonApi,
  type GecersizDeger, type KartMetinleri, type ManuelGirdisi, type Sablon, type SablonAyari, type SablonHatasi,
} from "@/services/sessionPlans";
import type { Design } from "@/theme/design";
import { decimalText } from "@/utils/driveInputs";
import { colors, radius } from "@/theme/tokens";

const shown = (n: number): string => decimalText(String(n));

/** Ayarın değerleri: ilk satır özet, kart değerleri farklıysa altında bobin satırları (görünmeyen değerle kayıt / yükleme olmaz). */
const ayarSatirlari = (t: TFunction, ayar: SablonAyari): string[] => [
  t("kontrol.sablon.ozet", { hz: shown(ayar.frequency), duty: shown(ayar.duty), faz: shown(ayar.phase), dk: ayar.duration_minutes, liste: bobinListesi(ayar.coil_ids) }),
  ...ayar.bobin_parametreleri.map((b) =>
    t("kontrol.sablon.bobinSatiri", { id: b.coil_id, hz: shown(b.frequency), duty: shown(b.duty), faz: shown(b.phase), dk: b.duration_minutes ?? ayar.duration_minutes })),
];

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
function gecersizMetni(t: TFunction, { ham: raw, alan, bobin }: GecersizDeger): string {
  const ham = decimalText(raw);
  const ad = {
    freq: t("kontrol.panel.frekansHz"), duty: t("kontrol.panel.dutyYuzde"), phase: t("kontrol.panel.fazDerece"), duration: t("kontrol.panel.sureDk"),
  }[alan];
  const metin = bobin === null ? t("kontrol.sablon.gecersiz", { ham, alan: ad }) : t("kontrol.sablon.gecersizBobin", { ham, alan: ad, id: bobin });
  return alan === "duration" ? `${metin} ${t("kontrol.ekran.sureOlmaz")}` : metin; // BG78: "0,5" okunur ama olmaz — neden yazılır
}

interface SavedSettingsInput {
  /** Manuel sekmesinin üst satırı + seçili görünür bobinler + bilinen sürüş kipi. */
  manuel: Omit<ManuelGirdisi, "kartlar">;
  /** Bobin kartlarının son giriş metinleri (sekme açılırken bir kez okunur — bu sekme açıkken kartlar çizili değildir, değişmez). */
  kartlariAl: () => Record<number, KartMetinleri>;
  seansSuruyor: boolean;
  baglantiYok: boolean;
  onYukle: (sablon: Sablon) => void;
  /** BG61: araştırmada ipucu "hasta / sahip" demez. */
  research: boolean;
}

export function useSavedSettings(
  active: boolean, { manuel, kartlariAl, seansSuruyor, baglantiYok, onYukle, research }: SavedSettingsInput,
): { list: ReactNode; save: ReactNode } {
  const { t } = useTranslation();
  const design = useDesign();
  const styles = useDesignStyles(createStyles);
  const nameHint = research ? t("kontrol.sablon.adIpucuArastirma") : t("kontrol.sablon.adIpucu");
  const [kartlar, setKartlar] = useState<Record<number, KartMetinleri>>({});
  const [liste, setListe] = useState<Sablon[] | null>(null);
  const [azami, setAzami] = useState(0);
  const [listeHatasi, setListeHatasi] = useState<SablonHatasi | null>(null);
  const [islemHatasi, setIslemHatasi] = useState<SablonHatasi | null>(null);
  const [bilgi, setBilgi] = useState("");
  const [ad, setAd] = useState("");
  const [duzenlenen, setDuzenlenen] = useState<{ kimlik: string; ad: string } | null>(null);
  const [mesgul, setMesgul] = useState(false);
  /** ⋮ ile düğmeleri açılan ayar. */
  const [acikMenu, setAcikMenu] = useState<string | null>(null);
  /** Telefonda kaydetme bölümü düğmeyle açılır (tasarım s. 144). */
  const [kaydetAcik, setKaydetAcik] = useState(false);
  const [acildi, setAcildi] = useState(false);
  if (active !== acildi) {
    setAcildi(active);
    if (active) {
      setKartlar(kartlariAl());
      setListe(null); setListeHatasi(null); setIslemHatasi(null);
      setBilgi(""); setAd(""); setDuzenlenen(null); setMesgul(false); setAcikMenu(null); setKaydetAcik(false);
    }
  }
  /** Sekmenin kaçıncı açılışı: kapanmış sekmenin geç gelen yanıtı yok sayılır. */
  const acilisRef = useRef(0);
  const siraRef = useRef(0);
  // Yükleme yanıtı beklerken başlayan seans (başka cihaz) — değerler çalışan seansın "Parametreleri Uygula" kaynağına yazılmaz.
  const seansRef = useRef(seansSuruyor);
  useEffect(() => { seansRef.current = seansSuruyor; }, [seansSuruyor]);
  useEffect(() => {
    if (!active) return undefined;
    return () => { acilisRef.current += 1; siraRef.current += 1; };
  }, [active]);

  const listele = useCallback(async () => {
    const sira = ++siraRef.current;
    const r = await sablonApi.listele();
    if (sira !== siraRef.current) return; // yalnız SON isteğin yanıtı
    setListeHatasi(r.tamam ? null : r.hata);
    if (r.tamam) { setListe(r.veri.sablonlar); setAzami(r.veri.azami); }
  }, []);
  // GEÇ GELEN VERİ: bağlantı yokken açılan sekme, bağlantı gelince listeyi yeniden ister (eski "ulaşılamadı" kalmaz).
  useEffect(() => {
    if (active && !baglantiYok) void listele();
  }, [active, baglantiYok, listele]);

  /** Tek işlem kuralı: ikinci dokunuş yutulur; hata metni eylem söyler; şablon başka cihazda silindiyse liste tazelenir. */
  const calistir = async <T,>(is: () => Promise<{ tamam: true; veri: T } | { tamam: false; hata: SablonHatasi }>, bitti: (veri: T) => void) => {
    const acilis = acilisRef.current;
    setMesgul(true); setIslemHatasi(null); setBilgi("");
    const r = await is();
    if (acilis !== acilisRef.current) return;
    setMesgul(false);
    if (r.tamam) { bitti(r.veri); return; }
    setIslemHatasi(r.hata);
    if (r.hata === "sablonYok") void listele();
  };

  const hata = islemHatasi ?? listeHatasi;
  const toplanan = ayariTopla({ ...manuel, kartlar });
  const kaydet = (ayar: SablonAyari) => calistir(() => sablonApi.kaydet(ad.trim(), ayar), (v) => {
    setAd(""); setKaydetAcik(false); setBilgi(t("kontrol.sablon.kaydedildi", { ad: v.sablon.ad }));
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

  const list = (
    // Telefonda başlıksız (tasarım s. 144): adı üstündeki sekmede yazar.
    <Panel title={design.phone ? undefined : t("kontrol.sablon.baslik")} testID="kontrol-sablon">
      {seansSuruyor ? <Notice tone="warn" text={research ? t("kontrol.sablon.seansVarArastirma") : t("kontrol.sablon.seansVar")} testID="sablon-seans-var" /> : null}
      {hata !== null ? (
        <Notice tone="danger" live="polite" text={hataMetni(t, hata, azami)} testID="sablon-hata"
          action={listeHatasi !== null ? (
            <Button variant="secondary" icon={<RefreshCw />} label={t("kontrol.sablon.yenidenDene")} onPress={() => void listele()} testID="sablon-yeniden-dene" />
          ) : undefined} />
      ) : null}
      {bilgi ? <Text style={styles.done} accessibilityLiveRegion="polite">{bilgi}</Text> : null}

      {/* INC-D-75 (5): bağlantı yokken istek gitmez → bitmeyen çark yerine nedeni (bağlantı gelince liste kendiliğinden istenir). */}
      {liste === null && listeHatasi === null && baglantiYok ? <Text style={styles.hint}>{t("kontrol.sablon.baglantiYok")}</Text> : null}
      {liste === null && listeHatasi === null && !baglantiYok ? <ListSkeleton label={t("kontrol.sablon.aliniyor")} /> : null}
      {liste?.length === 0 ? <Text style={styles.hint} testID="sablon-bos">{t("kontrol.sablon.bos")}</Text> : null}
      {liste?.length ? (
        <List>
          {liste.map((s) => (
            <View key={s.kimlik} style={styles.item} testID={`sablon-${s.kimlik}`}>
              {duzenlenen?.kimlik === s.kimlik ? (
                <>
                  <TextField label={t("kontrol.sablon.adEtiketi")} hint={nameHint} value={duzenlenen.ad} maxLength={60}
                    onChangeText={(v) => setDuzenlenen({ kimlik: s.kimlik, ad: v })} testID="sablon-yeni-ad" />
                  <View style={styles.buttons}>
                    <Button label={t("kontrol.sablon.adDegistir")} disabled={mesgul || !duzenlenen.ad.trim()}
                      onPress={() => void adYaz(duzenlenen)} testID="sablon-ad-kaydet" />
                    <Button variant="secondary" label={t("ortak.vazgec")} onPress={() => setDuzenlenen(null)} testID="sablon-ad-vazgec" />
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.itemRow}>
                    {design.phone ? null : <View style={styles.slot}><Star color={colors.textSecondary} size={design.control.icon} /></View>}
                    <View style={styles.itemText}>
                      <Text style={styles.name}>{s.ad}</Text>
                      {ayarSatirlari(t, s.ayar).map((satir) => <Text key={satir} style={styles.hint}>{satir}</Text>)}
                    </View>
                    <View style={styles.itemActions}>
                      <Button variant="secondary" icon={<Upload />} label={design.phone ? t("kontrol.sablon.yukleKisa") : t("kontrol.sablon.yukle")} accessibilityLabel={research ? t("kontrol.sablon.yukleEtiketiArastirma", { ad: s.ad }) : t("kontrol.sablon.yukleEtiketi", { ad: s.ad })}
                        disabled={mesgul || seansSuruyor} onPress={() => void yukle(s)} testID={`sablon-yukle-${s.kimlik}`} />
                      <IconButton label={t("kontrol.sablon.dahaFazla", { ad: s.ad })} onPress={() => setAcikMenu(acikMenu === s.kimlik ? null : s.kimlik)}
                        testID={`sablon-diger-${s.kimlik}`}>
                        <EllipsisVertical color={colors.textSecondary} size={design.control.icon} />
                      </IconButton>
                    </View>
                  </View>
                  {acikMenu === s.kimlik ? (
                    <View style={styles.buttons}>
                      <Button variant="secondary" label={t("kontrol.sablon.adDegistir")} accessibilityLabel={t("kontrol.sablon.adDegistirEtiketi", { ad: s.ad })}
                        disabled={mesgul} onPress={() => setDuzenlenen({ kimlik: s.kimlik, ad: s.ad })} testID={`sablon-ad-${s.kimlik}`} />
                      {toplanan.tamam ? (
                        <Button variant="secondary" label={t("kontrol.sablon.guncelle")} accessibilityLabel={t("kontrol.sablon.guncelleEtiketi", { ad: s.ad })}
                          disabled={mesgul} onPress={() => void uzerineYaz(s, toplanan.ayar)} testID={`sablon-guncelle-${s.kimlik}`} />
                      ) : null}
                      <Button variant="dangerOutline" label={t("ortak.sil")} accessibilityLabel={t("kontrol.sablon.silEtiketi", { ad: s.ad })}
                        disabled={mesgul} onPress={() => void sil(s)} testID={`sablon-sil-${s.kimlik}`} />
                    </View>
                  ) : null}
                </>
              )}
            </View>
          ))}
        </List>
      ) : null}
      <InfoLine text={research ? t("kontrol.sablon.aciklamaArastirma") : t("kontrol.sablon.aciklama")} />
    </Panel>
  );

  const ayar = toplanan.tamam ? toplanan.ayar : null;
  const save = design.phone && !kaydetAcik ? (
    <Button variant="secondary" size="lg" block icon={<Save />} label={t("kontrol.sablon.kaydetBaslik")} onPress={() => setKaydetAcik(true)} testID="sablon-kaydet-ac" />
  ) : (
    <Panel title={t("kontrol.sablon.kaydetBaslik")} onClose={design.phone ? () => setKaydetAcik(false) : undefined} testID="sablon-kaydet-karti"
      footer={(
        <View style={styles.footer}>
          <Button block icon={<Save />} label={t("kontrol.sablon.kaydet")} disabled={mesgul || !ayar || !ad.trim()}
            onPress={() => void kaydet(ayar as SablonAyari)} testID="sablon-kaydet" />
          {ayar && !ad.trim() ? <LockReason text={t("kontrol.sablon.onceAd")} testID="sablon-once-ad" /> : null}
        </View>
      )}
    >
      {toplanan.tamam ? (
        <View>
          <Text style={styles.hint}>{t("kontrol.sablon.kaydedilecek")}</Text>
          <List testID="sablon-kaydedilecek">
            <ValueRow label={t("kontrol.sablon.deger.frekans")} value={t("kontrol.sablon.deger.frekansDegeri", { hz: shown(toplanan.ayar.frequency) })} />
            <ValueRow label={t("kontrol.sablon.deger.dutyFaz")} value={t("kontrol.sablon.deger.dutyFazDegeri", { duty: shown(toplanan.ayar.duty), faz: shown(toplanan.ayar.phase) })} />
            <ValueRow label={t("kontrol.sablon.deger.sure")} value={t("ana.dakika", { dk: toplanan.ayar.duration_minutes })} />
            <ValueRow label={t("kontrol.baslatma.bobin")} value={bobinListesi(toplanan.ayar.coil_ids)} />
          </List>
          {ayarSatirlari(t, toplanan.ayar).slice(1).map((satir) => <Text key={satir} style={styles.hint}>{satir}</Text>)}
        </View>
      ) : (
        <Notice tone="warn" text={toplanan.neden === "bobinYok" ? t("kontrol.sablon.bobinYok") : gecersizMetni(t, toplanan)} testID="sablon-kaydedilemez" />
      )}
      <TextField label={t("kontrol.sablon.adEtiketi")} value={ad} onChangeText={setAd} maxLength={60} hint={nameHint}
        placeholder={research ? t("kontrol.sablon.adYerArastirma") : t("kontrol.sablon.adYer")} testID="sablon-ad" />
    </Panel>
  );
  return { list, save };
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    hint: { color: colors.textSecondary, fontSize: d.type.small },
    done: { color: colors.good, fontSize: d.type.body, fontWeight: "600" },
    item: { gap: d.space.md, paddingVertical: d.space.md },
    itemRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    itemText: { flex: 1, minWidth: 140, gap: 2 },
    itemActions: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    slot: { width: d.control.slot, height: d.control.slot, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSelected },
    name: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    footer: { flex: 1, gap: d.space.sm },
  });

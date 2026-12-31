// Author: mertaygn, cglrgrkn
/**
 * UX-024 (Y562, LİSTE-243-TAMAM B4; R243 D:G5b-4b) — HASTA SAYFASI.
 * ====================================================================
 * KUSUR: Hastalar listesinde karta dokununca hiçbir şey açılmıyordu; yalnız üç yazısız simge vardı, hastanın geçmişine giden yol yoktu.
 * Satıra dokun → bu sayfa: bilgi · son seanslar · son yapay zekâ sonucu · [Seans başlat], başlıkta düzenle / sil. Geniş ekranda listenin
 * sağında panel (`yanda`), dar ekranda pencere (tasarım s. 14, 81, 118, 142).
 * - Son seanslar Geçmiş listesinden (`/history/`, profil süzgeci sunucuda — `X-PEMF-Profil`) KİMLİKLE süzülür (INC-D-69, `sessionPatient`); en çok
 *   5. İlk sayfa bütün geçmiş değilse hasta sunucuya kimliğiyle ve adıyla ayrıca sorulur: seansı ne kadar eski olursa olsun görünür. "Tüm seansları Geçmiş'te gör ›" Geçmiş'i bu hastanın GÖRÜNÜR süzgeciyle açar (UX-013 tek kullanımlık istek).
 * - "Kayıtlı seans yok" YALNIZ doğruyken yazılır: bakılan sayfa doluysa "daha eski kayıtlar olabilir", "Benim" kapsamında "kendi seanslarınız".
 * - Ev sahibine seans / cihaz kaydı SIZMAZ (Geçmiş'te seanslar sekmesi yok — `gecmisSekmeleri`): çağıran `seanslarGoster` vermez.
 * - Eylemler çağıranın (PatientScreen) mevcut işlevleridir — silme / düzenleme / başlatma kuralları AYNEN orada (kimlik, Y92, Y349).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { History, Pencil, Play, ScanSearch, Trash2 } from "lucide-react-native";
import { SpeciesIcon } from "@/components/domain/SpeciesIcon";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { IconButton } from "@/components/ui/IconButton";
import { List } from "@/components/ui/ListRow";
import { Panel, Section } from "@/components/ui/Panel";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ValueRow } from "@/components/ui/ValueRow";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { useDesignStyles } from "@/hooks/useDesign";
import { useLargeText } from "@/hooks/useLargeText";
import { useLock } from "@/hooks/useLock";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { seansDurumTonu } from "@/utils/sessionTone";
import { measureText } from "@/utils/measureText";
import { inScope, type PatientScope } from "@/utils/patientScope";
import { mergeSessions, seansHastaEslesmesi } from "@/utils/sessionPatient";
import { bobinAraligiMetni, seansSureMetni, seansTarihi, statusEtiketi } from "@/utils/sessionRow";

/** Son seanslar listesinin en çok satırı (fazlası "Tüm seanslar" ile Geçmiş'te). */
export const HASTA_SAYFASI_SEANS = 5;
/** Bir istekte okunan en yeni seans sayısı — sayfa DOLU geldiyse daha eskisi olabilir. */
export const HASTA_SAYFASI_BAKILAN = 50;
/** Sunucunun kabul ettiği en uzun arama. */
const ARAMA_EN_UZUN = 200;
const dolu = (liste: any[]): boolean => liste.length >= HASTA_SAYFASI_BAKILAN;
/** INC-B-46 (3): gösterilen satırlardan biri sürüyor görünürken yineleme aralığı — Seans Geçmişi'nin yedeğiyle aynı (`GECMIS_YENILEME_MS`). */
const AKTIF_SATIR_YENILEME_MS = 30_000;

/** Panelin bir bilgi satırı: "Sahip — Ayşe". */
export interface HastaBilgisi { ad: string; deger: string }

export function PatientPage({
  id,
  ad,
  adTek,
  kayitliKimlikler,
  tur,
  altBaslik,
  bilgiler,
  sonAnaliz,
  kapsam,
  yanda = false,
  arastirma = false,
  onSeansBaslat,
  onDegerlendir,
  onTumSeanslar,
  onDuzenle,
  onSil,
  onClose,
}: {
  /** Hastanın kimliği — seanslar bununla eşlenir (kimliksiz eski kayıtta yok). */
  id?: string | null;
  /** Hasta / örnek / hayvan adı (sayfa yalnız açıkken çizilir — çağıran söker). */
  ad: string;
  /** Bu ad kayıtlı hastalar içinde tek mi (`adTekMi`). */
  adTek: boolean;
  /** INC-B-45 (1): kayıtlı hastaların kimlikleri — silinmiş yinelenen kartın aynı adlı seansı sayıya girsin. */
  kayitliKimlikler?: readonly (string | null | undefined)[];
  /** Türün simgesi için kayıttaki tür. */
  tur?: string | null;
  altBaslik: string;
  /** Çağıranın listeyle AYNI kuralla hazırladığı dolu bilgi satırları (profil sözlüğü orada). */
  bilgiler: HastaBilgisi[];
  sonAnaliz: string | null;
  /** INC-A-38 (KVKK): `/history/` operatör süzgeci UYGULAMAZ → liste ekranın KENDİ kapsamıyla süzülür (D2.70 · Y103: kimliksizken kayıt yok). */
  kapsam: { scope: PatientScope; myEmail: string };
  /** Listenin sağındaki sütunda çizilir (geniş ekran); verilmezse kendi penceresinde. */
  yanda?: boolean;
  /** Araştırma dili: "Son deneyler", "Deney başlat". */
  arastirma?: boolean;
  onSeansBaslat?: () => void;
  /** Ev sahibi: bu hayvan seçili, Kedim ekranı. */
  onDegerlendir?: () => void;
  /** Verilirse "Son seanslar" bölümü + "Tüm seansları Geçmiş'te gör ›" çizilir; ev sahibinde VERİLMEZ (seans sızmaz). */
  onTumSeanslar?: () => void;
  onDuzenle: () => void;
  onSil: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [okunan, setOkunan] = useState<{ liste: any[]; dahaVar: boolean } | null | "hata">(null);
  const seanslarGoster = onTumSeanslar !== undefined;
  // INC-D-68 (Y221): telefonda bu pencere kabuğun ACİL DURDUR'unu örter → sürüşte / belirsizlikte çizilmez, açıksa kapanır.
  // Sağ sütun pencere değildir, hiçbir şeyi örtmez.
  const acik = useCloseDialogOnDrive(!yanda, onClose);

  const istekRef = useRef(0);
  const sonOkunanRef = useRef(0);
  const seanslariIste = useCallback(async () => {
    const sira = ++istekRef.current;
    const iste = (suzgec = "") => apiGet<any[] | null>(`/history/?limit=${HASTA_SAYFASI_BAKILAN}${suzgec}`, null, { silent: true });
    const sonlar = await iste();
    const eksik = Array.isArray(sonlar) && dolu(sonlar);
    // Kimlik ve ad AYRI sorulur: kimlikle hastanın kendi seansları, adla kime ait olduğu yazılmamış eskiler (sayıları söylenir). Eski sunucu iki
    // süzgeci de tanımaz, son sayfayı verir → eşleme yine aşağıda, çizerken. Kimlik yoksa hiç gönderilmez (boş değeri sunucu reddeder).
    const [adla, kimlikle] = await Promise.all([
      eksik ? iste(`&q=${encodeURIComponent(ad.trim().slice(0, ARAMA_EN_UZUN))}`) : [],
      eksik && id ? iste(`&patient_uuid=${encodeURIComponent(id)}`) : [],
    ]);
    if (!Array.isArray(sonlar) || !Array.isArray(adla) || !Array.isArray(kimlikle)) {
      setOkunan((once) => (once === null ? "hata" : once)); // okunamayan yenileme listeyi SİLMEZ
    } else if (sira > sonOkunanRef.current) { // önce istenenin GEÇ yanıtı yenisini ezmez
      sonOkunanRef.current = sira;
      setOkunan({ liste: mergeSessions(sonlar, [...adla, ...kimlikle]), dahaVar: dolu(id ? kimlikle : adla) });
    }
  }, [id, ad]);
  useEffect(() => {
    if (seanslarGoster) void seanslariIste();
  }, [seanslarGoster, seanslariIste]);
  // INC-D-73 (5), GEÇ GELEN VERİ (Seans Geçmişi'nin `sessizTazele` deseni): sayfa açıkken bağlantı gelince ve canlı seans AKTİF → BİTTİ olunca
  // liste çarksız yenilenir ("Seanslar yüklenemedi" kalmaz, biten seans görünür).
  const { snapshot, wsConnected } = useLiveData();
  const canliAktif = snapshot?.activeTreatment?.isActive === true;
  const oncekiRef = useRef({ wsConnected, canliAktif });
  useEffect(() => {
    const once = oncekiRef.current;
    oncekiRef.current = { wsConnected, canliAktif };
    if (seanslarGoster && ((wsConnected && !once.wsConnected) || (once.canliAktif && !canliAktif))) void seanslariIste();
  }, [seanslarGoster, wsConnected, canliAktif, seanslariIste]);

  // Süzme ÇİZERKEN (kimlik, kapsam ya da hasta listesi sonradan değişirse yanıt beklenmeden yeniden süzülür).
  const okundu = okunan !== null && okunan !== "hata";
  const kapsamdakiler = okundu ? okunan.liste.filter((x) => inScope(x, kapsam.scope, kapsam.myEmail)) : [];
  const eslesme = (x: any) => seansHastaEslesmesi(x, { id, ad, adTek, kayitliKimlikler });
  const seanslar = kapsamdakiler.filter((x) => eslesme(x) === "evet").slice(0, HASTA_SAYFASI_SEANS);
  const belirsiz = kapsamdakiler.filter((x) => eslesme(x) === "belirsiz").length;
  // INC-B-46 (3), GEÇ GELEN VERİ: Durdur / ACİL DURDUR'da "bitti" yayını kayıt kapanışından ÖNCE gelir → kenardaki tek yenileme satırı hâlâ
  // "Aktif" okuyabilir. Sürüyor görünen satır varken aralıkla sessiz yinelenir, satır kapanınca durur.
  const aktifSatirVar = seanslar.some((x) => seansDurumTonu(x.session_status) === "suruyor");
  useEffect(() => {
    if (!aktifSatirVar) return undefined;
    const saat = setInterval(() => void seanslariIste(), AKTIF_SATIR_YENILEME_MS);
    return () => clearInterval(saat);
  }, [aktifSatirVar, seanslariIste]);
  const eskisiOlabilir = okundu && okunan.dahaVar && seanslar.length < HASTA_SAYFASI_SEANS;

  /** "50 Hz · 20 dk"; bobin başına ayarlı seansta üst satırın frekansı hiçbir bobine gitmediği için yazılmaz (DT-K2). */
  const seansDegeri = (x: any): string =>
    [!bobinAraligiMetni(t, x) && Number(x.frequency_hz) > 0 ? `${measureText(Number(x.frequency_hz))} Hz` : "", seansSureMetni(t, x)].filter(Boolean).join(" · ");
  /** Olağan bitiş yazılmaz; durdurulan, süren, yarıda kesilen seans tarihin yanında söylenir. */
  const seansAdi = (x: any): string =>
    [seansTarihi(x), seansDurumTonu(x.session_status) === "iyi" ? "" : statusEtiketi(x.session_status, x.durdurma_nedeni, x.kapanis_nedeni)].filter(Boolean).join(" · ");

  const lockOf = useLock();
  const large = useLargeText();
  const baslik = (
    <View style={s.header}>
      <View style={[s.identity, large && s.wholeRow]}>
        <View style={s.slot}><SpeciesIcon species={tur} color={colors.textSecondary} size={s.slotIcon.width} /></View>
        <View style={s.names}>
          <Text style={s.name} accessibilityRole="header">{ad}</Text>
          {altBaslik ? <Text style={s.kind}>{altBaslik}</Text> : null}
        </View>
      </View>
      <View style={s.headerActions}>
        <IconButton label={t("hasta.liste.duzenleEtiketi", { name: ad })} onPress={onDuzenle} locked={lockOf({ permission: "patient.write" })} testID="hasta-sayfasi-duzenle">
          <Pencil color={colors.text} size={s.actionIcon.width} />
        </IconButton>
        <IconButton label={t("hasta.liste.silEtiketi", { name: ad })} onPress={onSil} locked={lockOf({ permission: "record.delete" })} testID="hasta-sayfasi-sil">
          <Trash2 color={colors.text} size={s.actionIcon.width} />
        </IconButton>
        <CloseButton onPress={onClose} testID="hasta-sayfasi-kapat" />
      </View>
    </View>
  );
  const govde = (
    <>
      {bilgiler.length > 0 ? <List>{bilgiler.map((b) => <ValueRow key={b.ad} label={b.ad} value={b.deger} />)}</List> : null}
      {seanslarGoster ? (
        <Section title={arastirma ? t("hasta.sayfa.sonDeneyler") : t("hasta.sayfa.sonSeanslar")} testID="hasta-sayfasi-seanslar">
          {okunan === null ? (
            <ActivityIndicator color={colors.accent} />
          ) : okunan === "hata" ? (
            <View style={s.retry}>
              <Text style={s.note}>{t("hasta.sayfa.seanslarYuklenemedi")}</Text>
              <Button label={t("ortak.tekrarDene")} variant="secondary" size="sm" onPress={() => { setOkunan(null); void seanslariIste(); }} testID="hasta-sayfasi-tekrar-dene" />
            </View>
          ) : seanslar.length === 0 ? (
            eskisiOlabilir ? null : <Text style={s.note}>{kapsam.scope === "all" ? t("hasta.sayfa.seansYok") : t("hasta.sayfa.seansYokBenim")}</Text>
          ) : (
            <List>
              {seanslar.map((x) => <ValueRow key={x.id} label={seansAdi(x)} value={seansDegeri(x)} testID={`hasta-sayfasi-seans-${x.id}`} />)}
            </List>
          )}
          {eskisiOlabilir ? <Text style={s.note} testID="hasta-sayfasi-eskisi-olabilir">{t("hasta.sayfa.yalnizSonlar", { n: HASTA_SAYFASI_BAKILAN })}</Text> : null}
          {belirsiz > 0 ? <Text style={s.note} testID="hasta-sayfasi-ad-belirsiz">{t("hasta.sayfa.adBelirsiz", { count: belirsiz })}</Text> : null}
          <View style={s.link}>
            <Button label={t("hasta.sayfa.tumSeanslar")} icon={<History />} variant="link" onPress={onTumSeanslar} testID="hasta-sayfasi-tum-seanslar" />
          </View>
        </Section>
      ) : null}
      {sonAnaliz ? (
        <Section title={t("hasta.sayfa.sonAnaliz")}>
          <Text style={s.analysis} testID="hasta-sayfasi-son-analiz">{sonAnaliz}</Text>
        </Section>
      ) : null}
    </>
  );
  // Ekranın tek dolu düğmesi: seans / deney başlat; ev sahibinde değerlendir.
  const asilIs = onSeansBaslat ? (
    <Button
      label={arastirma ? t("hasta.sayfa.deneyBaslat") : t("hasta.sayfa.seansBaslat")}
      accessibilityLabel={t("hasta.liste.seansBaslatEtiketi", { name: ad })}
      icon={<Play />}
      onPress={onSeansBaslat}
      block
      testID="hasta-sayfasi-baslat"
    />
  ) : onDegerlendir ? (
    <Button label={t("hasta.sayfa.degerlendir")} icon={<ScanSearch />} onPress={onDegerlendir} block testID="hasta-sayfasi-degerlendir" />
  ) : null;

  if (yanda) {
    return (
      <Panel flush footer={asilIs} testID="hasta-sayfasi">
        <View style={s.panelHeader}>{baslik}</View>
        <View style={s.panelBody}>{govde}</View>
      </Panel>
    );
  }
  return (
    <ScrollableModalCard visible={acik} onRequestClose={onClose} align="auto" header={baslik} footer={asilIs} testID="hasta-sayfasi">
      <View style={s.windowBody}>{govde}</View>
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    identity: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 160, flexDirection: "row", alignItems: "center", gap: d.space.md }, // DA-50: uzun adda düğmeler alt satıra iner, ad sıkışmaz
    // Yazı büyütülünce düğmeler alt satıra iner, ad ortadan bölünmez. `flexBasis` yetmez: telefon bu öğenin tabanını 0 sayar (`fillWrapRow`).
    wholeRow: { minWidth: "100%" },
    slot: { width: d.control.slot, height: d.control.slot, borderRadius: radius.pill, backgroundColor: colors.surfaceSelected, alignItems: "center", justifyContent: "center" },
    slotIcon: { width: d.control.icon + 5 },
    names: { flex: 1, minWidth: 0, gap: 2 },
    name: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    kind: { color: colors.textSecondary, fontSize: d.type.small },
    headerActions: { flexDirection: "row", alignItems: "center", marginLeft: "auto" },
    actionIcon: { width: d.control.icon },
    panelHeader: { paddingVertical: d.space.md, paddingHorizontal: d.layout.pad, borderBottomWidth: 1, borderBottomColor: colors.line },
    panelBody: { paddingVertical: d.space.sm, paddingHorizontal: d.layout.pad, gap: d.space.lg },
    windowBody: { gap: d.space.lg },
    retry: { alignItems: "flex-start", gap: d.space.sm },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    link: { alignItems: "flex-start" },
    analysis: { color: colors.text, fontSize: d.type.body },
  });

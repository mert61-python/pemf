// Author: mertaygn, cglrgrkn
/**
 * HASTA KAPISI — AI analizinden / tedaviden ÖNCE hasta seçimi (2026-08-07)
 *
 * NEDEN: AI sonuçları `ai_analyses`'e, seanslar tedavi geçmişine HASTA ADIYLA yazılır. Hasta
 * seçilmeden yapılan işlem geçmişte SAHİPSİZ görünür; "bu sonuç/tedavi hangi hayvana aitti?"
 * sorusu sonradan cevaplanamaz.
 *
 * AKIŞ (üç profilde de aynı, terimler profile göre değişir):
 *   1. Hasta seçili değilse → seçim kartı çıkar (sert kipte modüller gizlenir).
 *   2. Kayıtlı hasta varsa → listeden seç (arama ile).
 *   3. Kayıtlı hasta YOKSA ya da yeni eklenecekse → **Hastalar sekmesine yönlendirilir**
 *      (2026-08-08 sahip kararı; satır-içi mini form KALDIRILDI — hasta yönetimi TEK yerde
 *      olsun, iki ayrı ekleme yüzeyi tutarsızlık üretiyordu). Ev sahibi profiline de
 *      "patients" rotası eklendiği için üç profilde de bu ekran mevcuttur.
 *   4. Seçim oturum boyunca korunur (AppNavContext) → her modülde yeniden sorulmaz.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Cat, ChevronDown, ChevronUp, Dog, FlaskConical, PawPrint, Plus, RotateCw, Search } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { List, ListGroupHeader, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { TextField } from "@/components/ui/TextField";
import { tintIcon } from "@/components/ui/tintIcon";
import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useTapGuard } from "@/hooks/useTapGuard";
import { useYeniKayitAc } from "@/hooks/useYeniKayitAc";
import { apiGet } from "@/services/apiClient";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { splitBySearch } from "@/utils/searchTier";
import { effectiveScope, inScope, kimlikIstemiMetni, kimlikIstemi } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta, type HastaKaydi } from "@/utils/hastaKimligi";
import { ageText, weightText } from "@/utils/ageWeightText";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

interface Hasta extends HastaKaydi { id: string; species?: string; operator_email?: string | null }

/** DA-47: limitsiz `/patients` bütün tabloyu deşifre ettirir → önce ilk sayfa, kalanı ancak gerekirse. Okunamadıysa null ("kayıt yok" DEĞİL). */
export const PATIENT_PAGE = 30;
async function readFirstPatients(): Promise<{ list: Hasta[]; more: boolean } | null> {
  const r = await apiGet<{ data?: Hasta[]; total?: number } | null>(`/patients?limit=${PATIENT_PAGE}`, null, { silent: true });
  if (!Array.isArray(r?.data)) return null;
  // Eski sunucu `total` göndermez: dolu sayfanın ardı olabilir.
  return { list: r.data, more: r.total === undefined ? r.data.length >= PATIENT_PAGE : r.total > r.data.length };
}
async function readAllPatients(): Promise<Hasta[] | null> {
  const r = await apiGet<{ data?: Hasta[] } | null>("/patients", null, { silent: true });
  return Array.isArray(r?.data) ? r.data : null;
}

/** Profile göre terimler — ev sahibi "hasta" demez, "evcil hayvanım" der. */
// ⚠️ SÖZLÜK TAŞINDI (Faz 3): metinler `@/utils/profilSozlugu` içinde. AI Pro paneli de aynı
// terimlere ihtiyaç duyuyor; iki kopya, iki metnin sessizce ayrışması demekti. Metinler AYNEN.

/**
 * @param soft `true` → çocuklar HER ZAMAN render edilir; seçim kartı yalnız üstte uyarı olarak
 *   durur. **Kontrol ekranı için ZORUNLU:** sert kapı orada ACİL DURDUR butonunu da gizlerdi ve
 *   bobinler çalışırken operatör onlara ulaşamazdı. Tedaviyi asıl engelleyen şey `requirePatient`
 *   (başlatma yolundaki sert kontrol); bu bileşen orada yalnız seçimi kolaylaştırır.
 *   `false` (varsayılan) → AI Hub gibi güvenlik-kritik kontrol İÇERMEYEN ekranlarda sert kapı.
 */
/**
 * UX-036 (istem 136B G5b-3a): kapının satır içi SEÇİCİSİ (liste + arama + "ekle → Hastalar sekmesi") ayrı bileşen — AI Pro araştırma
 * panelinde akışın 1. adımı olarak da kullanılır (eskiden "seçilmedi" sorusu Başlat'a basınca çıkıyor, seçici sayfanın en üstündeydi).
 * Davranış PatientGate'tekiyle AYNI (kapsam süzgeci, kimlik istemi, profil sözlüğü); seçim AppNavContext'e yazılır.
 */
/**
 * INC-A-34 (Y644 · R4a5): "Hasta Ekle" yönlendirmesinin erişilebilirlik etiketi menüdeki GERÇEK adı söyler — AppShell NAV `patients` öğesinin
 * etiketiyle AYNI kural (ev sahibi "Hayvanlarım", araştırma "Örnekler", veteriner "Hastalar"). Eskiden her profilde "Hastalar sekmesine git".
 */
function hastalarMenuAdi(t: TFunction, petOwner: boolean, researcher: boolean): string {
  return petOwner ? t("kabuk.menu.hayvanlarim") : researcher ? t("kabuk.menu.ornekler") : t("kabuk.menu.hastalar");
}

/** Türün çizgi simgesi; araştırmada örnek hep şişedir, tanınmayan hayvan pati. */
function subjectIcon(species: string | undefined, researcher: boolean) {
  const s = (species ?? "").toLowerCase();
  return researcher ? <FlaskConical /> : /kedi|cat/.test(s) ? <Cat /> : /köpek|dog/.test(s) ? <Dog /> : <PawPrint />;
}

export function OrnekSecici({ onKapat }: { onKapat: () => void }) {
  const { t } = useTranslation();
  const { setSelectedPatient, selectedPatient } = useAppNav();
  const yeniKayitAc = useYeniKayitAc(true);
  const { isExpert, isResearcher } = useUserMode();
  const profil = isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner";
  const S = profilSozlugu({ petOwner: !isExpert && !isResearcher, researcher: isResearcher });
  // UX-105: telefonda (alt menülü kabuk) tam boy seçim — kutu sınırı yok (sayfa akışında, kabuğun kaydırmasıyla; modal yok → ACİL DURDUR örtülmez).
  const telefon = useResponsive().shellKind === "bottom";
  // ⚠️ D2.68 (B-6.12): KVKK kapsam TEK KAYNAĞI. Seçici eskiden `/patients`ın TAMAMINI listeliyordu → ev sahibi başka
  // hekimin/sahibin hayvanını seçip ona AI analizi yazdırabiliyordu (yanlış hastaya yazma; ölçüldü). Klinik profilleri
  // tüm kliniği seçer (A-01/A-28 açık model); ev sahibi HER ZAMAN "benim" (`effectiveScope`). Kimlik `operatorEmail`
  // (TEK KAYNAK); kimliksiz kipin kuralı `inScope`ta (D2.70). Kapı: __tests__/PatientGate.D268.kapsam.test.tsx.
  const op = useOperatorOptional();
  const myEmail = (op?.operatorEmail || "").toLowerCase();
  // Y115: kayıtlı operatörlü cihazda ev sahibinin seçicisi sahipsiz hayvanı GÖSTERMEZ (analiz yazılamaz).
  const kapsam = effectiveScope("all", { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  // BG83: "okunamadı" BOŞ liste DEĞİL — "Kayıtlı hasta yok" denip aynı hastaya ikinci kart açtırıyordu (HastaHizliSecim'in kuralı).
  const [liste, setListe] = useState<Hasta[] | "okunamadi" | null>(null);
  const [rest, setRest] = useState<"loading" | "failed" | "done">("loading");
  const [attempt, setAttempt] = useState(0);
  const [ara, setAra] = useState("");
  const { wsConnected } = useLiveData();
  const complete = useRef(false);
  const selectedId = useRef(selectedPatient?.id);

  // DA-47 · GEÇ GELEN VERİ: ilk sayfa gelince seçilebilir, kalanı ALTA eklenir (görünen satırlar parmağın altında yer değiştirmez). Okunamayan
  // liste "Tekrar dene" ile ya da bağlantı geri gelince yeniden okunur.
  useEffect(() => {
    if (complete.current) return undefined;
    let live = true;
    void (async () => {
      setRest("loading");
      const first = await readFirstPatients();
      if (!live) return;
      if (!first) { setListe("okunamadi"); return; }
      // UX-105: seçili (son kullanılan) hasta başta; kalan sıra sunucunun (yeniden eskiye) AYNEN.
      const shown = first.list.sort((a, b) => Number(b.id === selectedId.current) - Number(a.id === selectedId.current));
      setListe(shown);
      const all = first.more ? await readAllPatients() : shown;
      if (!live) return;
      if (!all) { setRest("failed"); return; }
      complete.current = true;
      const ids = new Set(shown.map((h) => h.id));
      setListe([...shown, ...all.filter((h) => !ids.has(h.id))]);
      setRest("done");
    })();
    return () => { live = false; };
  }, [attempt, wsConnected]);

  const sec = (h: Hasta) => {
    setSelectedPatient(secilenHasta(h));
    setAra("");
    onKapat();
  };

  /** SAHİP KARARI 2026-08-08: "Hasta Ekle" satır-içi form AÇMAZ → Hastalar sekmesine götürür.
   *  Hasta yönetimi tek yerde toplanır ve orada sahip/yaş/kilo gibi alanlar da doldurulabilir. */
  const hastalaraGit = () => { onKapat(); yeniKayitAc(); };

  // ⚠️ DENETİM 2026-08-17: ham `toLowerCase()` Türkçe'de İ→'i'+U+0307 ürettiği için "İpek" kaydı
  // "ipek" ile aranınca "Eşleşme yok." veriyordu. (Arama BOŞKEN tam liste gösterilip seçtirildiği
  // için hasta ULAŞILAMAZ değildi — kırık olan arama kısayoluydu.) Tek kaynak: `splitBySearch` (BG13: önce tam, altında benzer yazılış).
  const kapsamli = (Array.isArray(liste) ? liste : []).filter((h) => inScope(h, kapsam, myEmail));
  const bulunan = splitBySearch(kapsamli, ara, (h) => [h.name]);
  const none = bulunan.exact.length + bulunan.similar.length === 0;
  /** Kimlik varken kalan sayfa beklenir / okunamamış olabilir → "yok" DENMEZ. */
  const waiting = !!myEmail && rest === "loading";
  const incomplete = !!myEmail && rest === "failed";
  const retry = (
    <Button variant="secondary" label={t("ortak.tekrarDene")} icon={<RotateCw />} onPress={() => setAttempt((n) => n + 1)} testID="hasta-secici-yeniden" />
  );
  const s = useDesignStyles(createStyles);
  const row = (h: Hasta) => {
    const sahip = sahipYazisi(t, h.owner, profil); // BG2: aynı adlı iki hayvan sahibiyle ayrılır (sesli okumada da)
    return (
      <Fragment key={h.id}>
        {h === bulunan.similar[0] ? <View testID="hasta-secici-benzer"><ListGroupHeader title={t("hasta.liste.benzerYazilis")} /></View> : null}
        <ListRow
          title={h.name}
          subtitle={[h.species, sahip].filter(Boolean).join(" · ")}
          icon={subjectIcon(h.species ?? undefined, isResearcher)}
          selected={h.id === selectedPatient?.id}
          onPress={() => sec(h)}
          accessibilityLabel={[t("hasta.kapi.secEtiketi", { name: h.name }), sahip].filter(Boolean).join(", ")}
        />
      </Fragment>
    );
  };

  return (
    <Panel
      title={S.secKisa}
      onClose={onKapat}
      flush
      footer={liste === null ? undefined : (
        <Button variant="secondary" label={S.ekle} icon={<Plus />} onPress={hastalaraGit}
          accessibilityLabel={t("hasta.kapi.sekmeyeGit", { ekle: S.ekle, menu: hastalarMenuAdi(t, !isExpert && !isResearcher, isResearcher) })} />
      )}
    >
      {liste === null ? <View style={s.pad}><ActivityIndicator color={colors.accent} /></View> : (
        <>
          {liste === "okunamadi" ? (
            <View style={[s.pad, s.unread]} testID="hasta-secici-okunamadi">
              <Text style={s.note}>{t("hasta.kapi.hizliOkunamadi")}</Text>
              {retry}
            </View>
          ) : null}
          {kapsamli.length > 0 ? (
            <View style={s.pad}>
              <TextField label={t("hasta.kapi.araEtiketi")} icon={<Search />} value={ara} onChangeText={setAra} placeholder={t("hasta.kapi.araYer")} />
            </View>
          ) : null}
          {liste === "okunamadi" || (none && (waiting || incomplete)) ? null : none ? (
            <Text style={[s.pad, s.note]}>{!myEmail ? kimlikIstemi(kimlikIstemiMetni(), op?.kimlikDbOkunamiyor) : ara.trim() ? t("hasta.kapi.eslesmeYok") : S.bos}</Text>
          ) : (
            <ScrollView style={[s.list, !telefon && s.listCapped]} nestedScrollEnabled keyboardShouldPersistTaps="handled" testID="hasta-secici-liste">
              <List>{[...bulunan.exact, ...bulunan.similar].map(row)}</List>
            </ScrollView>
          )}
          {liste !== "okunamadi" && waiting ? <View style={s.pad}><ActivityIndicator color={colors.accent} testID="hasta-secici-kalan" /></View> : null}
          {incomplete ? (
            <View style={[s.pad, s.unread]} testID="hasta-secici-eksik">
              <Text style={s.note}>{t("hasta.kapi.kalaniOkunamadi")}</Text>
              {retry}
            </View>
          ) : null}
        </>
      )}
    </Panel>
  );

  // ⚠️ Y469 (istem 110 R1 · tezgâh 09-12 A1, sahip: "silinmemeli"): çocuklar HER İKİ durumda parçanın AYNI sırasında (2.) çizilir.
  // Eskiden hasta yokken 2., varken 3. sıradaydı → hasta seçilince React çocuk ağacını SÖKÜP yeniden kuruyordu: Kontrol'deki bobin
  // kartlarına girilen değerler "hasta seçin" uyarısından sonra hasta seçilince siliniyordu. Üst kısım (kart / şerit) tek öğe.
  // Kapı: screens/__tests__/Y469-ControlScreen-hasta-secimi-bobin-ayarlari.test.tsx.
  // ── Seçili hasta yok → KAPI (soft kipte çocuklar yine render edilir) ────────
}

export function PatientGate({ children, soft = false, seansSuruyor = false, secimIcerikte = false }: {
  children: React.ReactNode;
  soft?: boolean;
  /** SHP-12 c (c): seans sürerken (hasta seçili değilken) kart içeriğin ALTINA iner — seans kartı / durdurma üstte kalır. */
  seansSuruyor?: boolean;
  /** DA-11 (INC-B-22): içerik seçimi KENDİSİ soruyorsa (araştırma AI Pro'nun "1. adım: örnek" satırı) üstteki kart çizilmez — örnek bir kez
   *  sorulur. Yalnız `soft` ile anlamlı (sert kapıda içerik gizli olduğundan soracak kimse kalmazdı); seçiliyken şerit AYNEN. */
  secimIcerikte?: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { control, phone } = useDesign();
  const { selectedPatient, setSelectedPatient } = useAppNav();
  const yeniKayitAc = useYeniKayitAc(true);
  const { isExpert, isResearcher } = useUserMode();
  const S = profilSozlugu({ petOwner: !isExpert && !isResearcher, researcher: isResearcher });
  // INC-A-30 (UX-110 PatientGate kolu): ev sahibinde KAPSAMDAKİ tek hayvan kendiliğinden seçili. Kimlik + kapsam kuralı seçiciyle AYNI
  // (Y103 fail-closed · D2.68 / Y115); klinik / araştırmada YOK (yanlış hasta riski). GEÇ GELEN VERİ: kimlik sonradan gelince yeniden denenir.
  const op = useOperatorOptional();
  const benimEposta = (op?.operatorEmail || "").toLowerCase();
  const evSahibi = !isExpert && !isResearcher;
  const operatorKayitli = (op?.operators?.length ?? 0) > 0;
  const seciliAd = selectedPatient?.name;
  // UX-071 (ev sahibi kolu): liste OKUNDU ve HAM liste BOŞ → ilk kurulum karşılaması ("size ait yok" / "okunamadı" ilk kurulum DEĞİL).
  const [ilkKurulum, setIlkKurulum] = useState(false);
  // BG48: liste OKUNDU ve kapsamda hiç hayvan yok → seçilecek bir şey yok; parlak düğme "Hayvan Ekle" olur, "seçin" düğmesi çizilmez.
  const [secilecekYok, setSecilecekYok] = useState(false);
  // INC-A-56 (3) (R4a16-VG-3 · GEÇ GELEN VERİ): okuma başarısızsa (zaman aşımı / kopma / 503) bağlantı gelince YENİDEN okunur.
  const { wsConnected } = useLiveData();
  useEffect(() => {
    if (!evSahibi || seciliAd || !benimEposta) return;
    let iptal = false;
    const kapsam = effectiveScope("all", { isExpert: false, isResearcher: false, operatorKayitli });
    const own = (list: Hasta[]) => list.filter((h) => inScope(h, kapsam, benimEposta));
    void (async () => {
      const first = await readFirstPatients();
      if (iptal) return;
      let list = first?.list ?? null;
      // DA-47: "tek hayvan" / "hiç yok" kararı BÜTÜN listeye bakar; ilk sayfada iki hayvan varsa kalanı okumaya gerek yok.
      if (first?.more && own(first.list).length < 2) list = await readAllPatients();
      if (iptal) return;
      setIlkKurulum(list?.length === 0);
      const benim = own(list ?? []);
      setSecilecekYok(!!list && benim.length === 0);
      // INC-A-56 (1): kendiliğinden seçim İŞARETLİ — yalnız ev sahibi profilinde geçerli (AppNav başka profilde yok sayar).
      if (benim.length === 1) setSelectedPatient({ ...secilenHasta(benim[0]), kendiliginden: "pet_owner" });
    })();
    return () => { iptal = true; };
  }, [evSahibi, seciliAd, benimEposta, operatorKayitli, setSelectedPatient, wsConnected]);
  // D2.68 / Y115 kapsam kuralı seçicide (`OrnekSecici`) — TEK KAYNAK.
  const [acik, setAcik] = useState(false);
  const hastalaraGit = () => { setAcik(false); yeniKayitAc(); };
  const secici = <OrnekSecici onKapat={() => setAcik(false)} />;
  // BG92: seans bitince kart içeriğin altından ÜSTÜNE çıkar — "Durdur"a çift basışın ikincisi yeni yerindeki "Hasta seçin" / "Ekle"ye gitmesin.
  // Yalnız KART dokunuş almaz; içerik (ACİL DURDUR / Durdur) hiçbir an kapanmaz.
  const cardTaps = useTapGuard();
  const { hold } = cardTaps;
  const wasRunning = useRef(seansSuruyor);
  useEffect(() => {
    if (wasRunning.current && !seansSuruyor) hold();
    wasRunning.current = seansSuruyor;
  }, [seansSuruyor, hold]);

  if (!selectedPatient?.name) {
    const yalnizEkle = evSahibi && !!benimEposta && secilecekYok; // Y103: kimlik düşünce eski düzene döner
    const kart = (
      <View style={s.stack}>
        <View style={s.strip}>
          <View style={s.stripMain}>
            {tintIcon(isResearcher ? <FlaskConical /> : <PawPrint />, colors.accent, control.icon + 3)}
            <View style={s.stripText}>
              <Text style={s.title} accessibilityRole="header">{yalnizEkle ? S.ekle : S.secKisa}</Text>
              {evSahibi && benimEposta && ilkKurulum ? (
                <View style={s.steps} testID="kapi-karsilama">
                  <Text style={s.stepsTitle}>{t("hasta.kapi.karsilama.baslik")}</Text>
                  <Text style={s.note}>{t("hasta.kapi.karsilama.adim1")}</Text>
                  <Text style={s.note}>{t("hasta.kapi.karsilama.adim2")}</Text>
                  <Text style={s.note}>{t("hasta.kapi.karsilama.adim3")}</Text>
                </View>
              ) : (
                <Text style={s.note}>{S.uyari}</Text>
              )}
            </View>
          </View>
          {acik ? null : (
            <View style={[s.buttons, phone && s.buttonsWide]}>
              <Button testID="kapi-ekle" variant={yalnizEkle ? "primary" : "secondary"} grow={phone} label={S.ekle} icon={<Plus />} onPress={hastalaraGit}
                accessibilityLabel={t("hasta.kapi.sekmeyeGit", { ekle: S.ekle, menu: hastalarMenuAdi(t, !isExpert && !isResearcher, isResearcher) })} />
              {yalnizEkle ? null : (
                <Button grow={phone} label={S.secKisa} accessibilityLabel={S.secKisa} icon={<Search />} onPress={() => setAcik(true)} />
              )}
            </View>
          )}
        </View>
        {acik ? secici : null}
      </View>
    );
    // Y469: çocuklar HER durumda parçanın 2. konumunda; SHP-12 c (c): seans sürerken kart 3. konuma (içeriğin altına) iner.
    const gosterilen = soft && secimIcerikte ? null : <View pointerEvents={cardTaps.held ? "none" : "auto"} testID="hasta-kapisi">{kart}</View>;
    return (
      <>
        {seansSuruyor ? null : gosterilen}
        {soft ? children : null}
        {seansSuruyor ? gosterilen : null}
      </>
    );
  }

  const sahip = sahipYazisi(t, selectedPatient.owner, isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner");
  const facts = [selectedPatient.species, weightText(selectedPatient.weight), ageText(selectedPatient.age)].filter(Boolean).join(" · ");
  // ── Seçili hasta var → üstte ince şerit + içerik ────────────────────────────
  return (
    <>
      <>
        <Pressable style={[s.strip, s.stripButton]} onPress={() => setAcik((v) => !v)}
          accessibilityRole="button" accessibilityState={{ expanded: acik }}
          accessibilityLabel={t("hasta.kapi.degistirEtiketi", { tekil: S.tekil, name: selectedPatient.name })}>
          {tintIcon(subjectIcon(selectedPatient.species, isResearcher), colors.accent, control.icon + 3)}
          <Text style={s.selected}>
            <Text style={s.selectedName}>{selectedPatient.name}</Text>
            {facts ? ` · ${facts}` : null}
            {sahip ? <>{" · "}<Text testID="hasta-seridi-sahip">{sahip}</Text></> : null}
          </Text>
          {tintIcon(acik ? <ChevronUp /> : <ChevronDown />, colors.textSecondary, control.icon)}
        </Pressable>
        {acik ? secici : null}
      </>
      {children}
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    stack: { gap: d.layout.gap },
    strip: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: d.space.md,
      minHeight: d.control.row,
      paddingVertical: d.space.md,
      paddingHorizontal: d.layout.pad,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    // UX-076: şeridin tamamı dokunma hedefidir (≥ 44).
    stripButton: { flexWrap: "nowrap", minHeight: d.control.main },
    stripMain: { flexGrow: 1, flexShrink: 1, flexBasis: d.phone ? "100%" : 280, flexDirection: "row", alignItems: "center", gap: d.space.md },
    stripText: { flex: 1, gap: 2 },
    title: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    note: { color: colors.textSecondary, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.45) },
    steps: { gap: d.space.xs },
    stepsTitle: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    buttonsWide: { flexBasis: "100%", flexWrap: "nowrap" },
    selected: { flex: 1, color: colors.textSecondary, fontSize: d.type.body },
    selectedName: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    pad: { paddingHorizontal: d.layout.pad, paddingVertical: d.space.md },
    unread: { gap: d.space.sm, alignItems: "flex-start" },
    list: { borderTopWidth: 1, borderTopColor: colors.line },
    // Uzun kayıt listesi sayfayı aşağı itmesin; telefonda sayfa akışında tam boy (UX-105).
    listCapped: { maxHeight: d.control.row * 5 },
  });

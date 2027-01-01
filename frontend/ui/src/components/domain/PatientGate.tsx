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
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, ChevronDown, ChevronUp, PawPrint, Plus, RefreshCw, Search } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { ListDivider } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { TextField } from "@/components/ui/TextField";
import { STOP_BAR_MIN_HEIGHT } from "@/components/ui/stopBarPlacement";
import { tintIcon } from "@/components/ui/tintIcon";
import { PatientPickerProvider } from "@/components/domain/PatientPickerOutlet";
import { SampleIcon, SpeciesIcon } from "@/components/domain/SubjectIcon";
import { useAppNav } from "@/context/AppNavContext";
import { useScrollTo } from "@/context/ScrollToContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useMarkOnClose, useTapGuard } from "@/hooks/useTapGuard";
import { useLargeText } from "@/hooks/useLargeText";
import { useLock } from "@/hooks/useLock";
import { useOpenNewRecord } from "@/hooks/useOpenNewRecord";
import { apiGet } from "@/services/apiClient";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { animalDetails } from "@/utils/animalDetails";
import { splitBySearch } from "@/utils/searchTier";
import { effectiveScope, inScope, kimlikIstemiMetni, kimlikIstemi } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta, type HastaKaydi } from "@/utils/patientIdentity";
import { profilSozlugu } from "@/utils/profileTerms";
import { speciesLabel } from "@/utils/species";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

interface Hasta extends HastaKaydi { id: string; species?: string; breed?: string | null; operator_email?: string | null }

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

/** Listenin başı: arama kutusu ve ilk satırlar. Bu kadarı görünüyorsa sayfa yerinde kalır. */
const LIST_HEAD = 240;
/** Tarayıcıda ACİL DURDUR kaydırılan sayfanın tepesinde yapışık durur: liste onun altına denk gelmesin. Android'de düğme sayfanın dışındadır. */
const STICKY_STOP = Platform.OS === "web" ? STOP_BAR_MIN_HEIGHT : 0;

/** Seans'ta liste ACİL DURDUR'un altında açılır (tasarım s. 21); seans sürerken ekranın altında kalıp görülmüyordu. Başı görünmüyorsa sayfa ona
 *  gider: açılınca ve kayıtlar gelince (kutu o an büyür). */
function useShowList(active: boolean, loaded: boolean) {
  const box = useRef<View>(null);
  const scrollTo = useScrollTo();
  useEffect(() => {
    if (!active) return;
    scrollTo({ measureInWindow: (cb) => box.current?.measureInWindow((x, y, w, h) => cb(x, y - STICKY_STOP, w, Math.min(h, LIST_HEAD) + STICKY_STOP)) }, { ifHidden: true });
  }, [active, loaded, scrollTo]);
  return box;
}

/** Profile göre terimler — ev sahibi "hasta" demez, "evcil hayvanım" der. */
// ⚠️ SÖZLÜK TAŞINDI (Faz 3): metinler `@/utils/profileTerms` içinde. AI Pro paneli de aynı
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

export function OrnekSecici({ onKapat, inContent = false }: { onKapat: () => void; /** Liste açan satırın yanında değil, içeriğin içinde çizilir. */ inContent?: boolean }) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { setSelectedPatient, selectedPatient } = useAppNav();
  const yeniKayitAc = useOpenNewRecord(true);
  const yazmaKilidi = useLock()({ permission: "patient.write" });
  const { isExpert, isResearcher } = useUserMode();
  const profil = isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner";
  const S = profilSozlugu({ petOwner: !isExpert && !isResearcher, researcher: isResearcher });
  // UX-105: telefonda (alt menülü kabuk) tam boy seçim — kutu sınırı yok (sayfa akışında, kabuğun kaydırmasıyla; modal yok → ACİL DURDUR örtülmez).
  const telefon = useResponsive().shellKind === "bottom";
  // ⚠️ D2.68 (B-6.12): KVKK kapsam TEK KAYNAĞI. Seçici eskiden `/patients`ın TAMAMINI listeliyordu → ev sahibi başka
  // hekimin/sahibin hayvanını seçip ona AI analizi yazdırabiliyordu (yanlış hastaya yazma; ölçüldü). Klinik profilleri
  // tüm kliniği seçer (A-01/A-28 açık model); ev sahibi HER ZAMAN "benim" (`effectiveScope`). Kimlik `operatorEmail`
  // (TEK KAYNAK); kimliksiz kipin kuralı `inScope`ta (D2.70). Kapı: __tests__/PatientGate.D268.scope.test.tsx.
  const op = useOperatorOptional();
  const myEmail = (op?.operatorEmail || "").toLowerCase();
  // Y115: kayıtlı operatörlü cihazda ev sahibinin seçicisi sahipsiz hayvanı GÖSTERMEZ (analiz yazılamaz).
  const kapsam = effectiveScope("all", { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  // BG83: "okunamadı" BOŞ liste DEĞİL — "Kayıtlı hasta yok" denip aynı hastaya ikinci kart açtırıyordu (QuickPatient'in kuralı).
  const [liste, setListe] = useState<Hasta[] | "okunamadi" | null>(null);
  const [rest, setRest] = useState<"loading" | "failed" | "done">("loading");
  const [attempt, setAttempt] = useState(0);
  const [ara, setAra] = useState("");
  const box = useShowList(inContent, liste !== null);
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
    <Button variant="secondary" size="sm" icon={<RefreshCw />} label={t("ortak.tekrarDene")} onPress={() => setAttempt((n) => n + 1)} testID="hasta-secici-yeniden" />
  );
  const row = (h: Hasta) => {
    const sahip = sahipYazisi(t, h.owner, profil); // BG2: aynı adlı iki hayvan sahibiyle ayrılır (sesli okumada da)
    const tur = [speciesLabel(t, h.species), (h.breed ?? "").trim()].filter(Boolean).join(" · ");
    const selected = h.id === selectedPatient?.id; // aynı adlı iki hastada da hangisi seçili: kimlikten
    return (
      <Pressable style={s.row} onPress={() => sec(h)} accessibilityRole="button"
        accessibilityState={{ selected }} aria-current={selected ? "true" : undefined}
        accessibilityLabel={[t("hasta.kapi.secEtiketi", { name: h.name }), sahip].filter(Boolean).join(", ")}>
        {tintIcon(isResearcher ? <SampleIcon hint={h.species} /> : <SpeciesIcon species={h.species} />, colors.textSecondary, d.control.icon)}
        <View style={s.rowText}>
          <Text style={s.rowName}>{h.name}</Text>
          {tur ? <Text style={s.quiet}>{tur}</Text> : null}
          {sahip && d.phone ? <Text style={s.quiet}>{sahip}</Text> : null}
        </View>
        {sahip && !d.phone ? <Text style={[s.quiet, s.rowOwner]}>{sahip}</Text> : null}
        {selected ? <Check color={colors.accent} size={d.control.icon} /> : null}
      </Pressable>
    );
  };

  return (
    <View ref={box} style={s.picker}>
      <View style={s.pickerHead}>
        <View style={s.fill}>
          {kapsamli.length > 0 ? (
            <TextField label={t("hasta.kapi.araEtiketi")} icon={<Search />} value={ara} onChangeText={setAra}
              placeholder={t("hasta.kapi.araYer")} />
          ) : <Text style={s.pickerTitle}>{S.secKisa}</Text>}
        </View>
        <CloseButton onPress={onKapat} />
      </View>

      {liste === null ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <>
          {liste === "okunamadi" ? <Notice tone="warn" text={t("hasta.kapi.hizliOkunamadi")} action={retry} testID="hasta-secici-okunamadi" /> : null}
          {liste === "okunamadi" || (none && (waiting || incomplete)) ? null : none ? (
            <Text style={s.quiet}>{!myEmail ? kimlikIstemi(kimlikIstemiMetni(), op?.kimlikDbOkunamiyor) : ara.trim() ? t("hasta.kapi.eslesmeYok") : S.bos}</Text>
          ) : (
            // Arama yazarken ilk dokunuş hastayı seçer, yalnız klavyeyi kapatmaz (GE-4).
            <ScrollView style={telefon ? s.listFull : s.list} nestedScrollEnabled keyboardShouldPersistTaps="handled" testID="hasta-secici-liste">
              {[...bulunan.exact, ...bulunan.similar].map((h, i) => (
                <Fragment key={h.id}>
                  {h === bulunan.similar[0] ? (
                    <Text style={[s.quiet, s.similar]} accessibilityRole="header" testID="hasta-secici-benzer">{t("hasta.liste.benzerYazilis")}</Text>
                  ) : i > 0 ? <ListDivider /> : null}
                  {row(h)}
                </Fragment>
              ))}
            </ScrollView>
          )}
          {liste !== "okunamadi" && waiting ? <ActivityIndicator color={colors.accent} testID="hasta-secici-kalan" /> : null}
          {incomplete ? <Notice tone="warn" text={t("hasta.kapi.kalaniOkunamadi")} action={retry} testID="hasta-secici-eksik" /> : null}
          <View style={s.actions}>
            <Button variant="link" icon={<Plus />} label={S.ekle} onPress={hastalaraGit} locked={yazmaKilidi}
              accessibilityLabel={t("hasta.kapi.sekmeyeGit", { ekle: S.ekle, menu: hastalarMenuAdi(t, !isExpert && !isResearcher, isResearcher) })} />
          </View>
        </>
      )}
    </View>
  );
}

  // ⚠️ Y469 (istem 110 R1 · tezgâh 09-12 A1, sahip: "silinmemeli"): çocuklar HER İKİ durumda parçanın AYNI sırasında (2.) çizilir.
  // Eskiden hasta yokken 2., varken 3. sıradaydı → hasta seçilince React çocuk ağacını SÖKÜP yeniden kuruyordu: Kontrol'deki bobin
  // kartlarına girilen değerler "hasta seçin" uyarısından sonra hasta seçilince siliniyordu. Üst kısım (kart / şerit) tek öğe.
  // Kapı: screens/__tests__/Y469-ControlScreen-patient-pick-coil-settings.test.tsx.
export function PatientGate({ children, soft = false, seansSuruyor = false, secimIcerikte = false, pickerInContent = false, pickerElsewhere = false, otherListOpen = false, onListOpen }: {
  children: ReactNode;
  soft?: boolean;
  /** Açık liste satırın altında değil, içerikteki `PatientPickerOutlet`te çizilir (Seans: ACİL DURDUR'un altı, tasarım s. 21). */
  pickerInContent?: boolean;
  /** Seçim listesi sayfada zaten açık (Yapay zekâ: modüle basılınca): kapı ikincisini açmaz, düğmesini de çizmez. */
  pickerElsewhere?: boolean;
  /** Ekranın kendi kısa hasta listesi (Kontrol: Başlat'ın üstünde) açık. Aynı anda tek liste: o açılınca kapınınki kapanır, kapınınki
   *  açılınca `onListOpen` ekrandakini kapatır. Kapının düğmesi yerinde kalır. */
  otherListOpen?: boolean;
  onListOpen?: () => void;
  /** SHP-12 c (c): seans sürerken (hasta seçili değilken) kart içeriğin ALTINA iner — seans kartı / durdurma üstte kalır. */
  seansSuruyor?: boolean;
  /** DA-11 (INC-B-22): içerik seçimi KENDİSİ soruyorsa (araştırma AI Pro'nun "1. adım: örnek" satırı) üstteki kart çizilmez — örnek bir kez
   *  sorulur. Yalnız `soft` ile anlamlı (sert kapıda içerik gizli olduğundan soracak kimse kalmazdı); seçiliyken şerit AYNEN. */
  secimIcerikte?: boolean;
}) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { selectedPatient, setSelectedPatient } = useAppNav();
  const yeniKayitAc = useOpenNewRecord(true);
  const yazmaKilidi = useLock()({ permission: "patient.write" });
  const large = useLargeText();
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
  const [istendi, setAcik] = useState(false);
  const acik = istendi && !otherListOpen; // ikisi aynı çizimde yer değiştirir: öteki liste yerini son düzende ölçer
  useMarkOnClose(acik); // liste kapanınca Kontrol'ün Başlat'ı yukarı kayar
  const hastalaraGit = () => { setAcik(false); yeniKayitAc(); };
  useEffect(() => { if (pickerElsewhere || otherListOpen) setAcik(false); }, [pickerElsewhere, otherListOpen]);
  const secici = acik ? <OrnekSecici onKapat={() => setAcik(false)} inContent={pickerInContent && (!!selectedPatient?.name || !seansSuruyor)} /> : null;
  // BG92: seans bitince kart içeriğin altından ÜSTÜNE çıkar — "Durdur"a çift basışın ikincisi yeni yerindeki "Hasta seçin" / "Ekle"ye gitmesin.
  // Yalnız KART dokunuş almaz; içerik (ACİL DURDUR / Durdur) hiçbir an kapanmaz.
  const cardTaps = useTapGuard();
  const { hold } = cardTaps;
  const wasRunning = useRef(seansSuruyor);
  useEffect(() => {
    if (wasRunning.current && !seansSuruyor) hold();
    wasRunning.current = seansSuruyor;
  }, [seansSuruyor, hold]);

  /** Seçici kapının altında mı çizilir, içeriğe mi verilir? Seans sürerken kapı içeriğin altındadır: seçici de onun yanında kalır. */
  const content = (picker: ReactNode) => <PatientPickerProvider value={pickerInContent ? picker : null}>{children}</PatientPickerProvider>;

  if (!selectedPatient?.name) {
    const yalnizEkle = evSahibi && !!benimEposta && secilecekYok; // Y103: kimlik düşünce eski düzene döner
    const karsilama = evSahibi && !!benimEposta && ilkKurulum;
    // Telefonda Seans'ın hasta satırı tek sıra (tasarım s. 144): açıklama yazılmaz, "Hasta Ekle" açılan listenin altındadır.
    const kisa = soft && d.phone && !yalnizEkle && !karsilama;
    const pickerBelow = soft && pickerInContent && !seansSuruyor;
    const stackActions = large && d.phone && !kisa; // büyük yazıda iki düğme yan yana sığmaz
    const ekle = (
      <Button variant={yalnizEkle ? "primary" : "secondary"} icon={<Plus />} label={d.phone && !yalnizEkle ? t("hasta.kapi.ekleKisa") : S.ekle} onPress={hastalaraGit} locked={yazmaKilidi} testID="kapi-ekle"
        accessibilityLabel={t("hasta.kapi.sekmeyeGit", { ekle: S.ekle, menu: hastalarMenuAdi(t, !isExpert && !isResearcher, isResearcher) })} />
    );
    const kart = (
      <View style={s.gate}>
        <View style={s.gateRow}>
          <View style={s.gateMain}>
            {tintIcon(isResearcher ? <SampleIcon /> : <PawPrint />, colors.accent, d.control.icon + 3)}
            <View style={s.fill}>
              <Text style={s.gateTitle}>{yalnizEkle ? S.ekle : S.secKisa}</Text>
              {kisa ? null : karsilama ? (
                <View style={s.steps} testID="kapi-karsilama">
                  <Text style={s.gateHint}>{t("hasta.kapi.karsilama.baslik")}</Text>
                  <Text style={s.gateHint}>{t("hasta.kapi.karsilama.adim1")}</Text>
                  <Text style={s.gateHint}>{t("hasta.kapi.karsilama.adim2")}</Text>
                  <Text style={s.gateHint}>{t("hasta.kapi.karsilama.adim3")}</Text>
                </View>
              ) : (
                <Text style={s.gateHint}>{S.uyari}</Text>
              )}
            </View>
          </View>
          {acik || pickerElsewhere ? null : (
            // Telefonda asıl düğme önde ve geniş, "Ekle" kısa (tasarım s. 153); bilgisayarda asıl düğme en sağda (s. 167).
            <View style={[s.actions, d.phone && !kisa && s.actionsPhone, stackActions && s.actionsStacked]}>
              {kisa || d.phone ? null : ekle}
              {yalnizEkle ? null : <Button grow={d.phone && !kisa && !stackActions} icon={<Search />} label={S.secKisa} onPress={() => { setAcik(true); onListOpen?.(); }} />}
              {!kisa && d.phone ? ekle : null}
            </View>
          )}
        </View>
        {pickerBelow ? null : secici}
      </View>
    );
    // Y469: çocuklar HER durumda parçanın 2. konumunda; SHP-12 c (c): seans sürerken kart 3. konuma (içeriğin altına) iner.
    const gosterilen = soft && secimIcerikte ? null : <View pointerEvents={cardTaps.held ? "none" : "auto"} testID="hasta-kapisi">{kart}</View>;
    return (
      <>
        {seansSuruyor ? null : gosterilen}
        {soft ? content(pickerBelow && gosterilen ? secici : null) : null}
        {seansSuruyor ? gosterilen : null}
      </>
    );
  }

  const sahip = sahipYazisi(t, selectedPatient.owner, isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner");
  const ayrinti = d.phone ? speciesLabel(t, selectedPatient.species) : animalDetails(t, selectedPatient);
  // Telefonda ve büyük yazıda sahip / grup adın altına iner; yanında durursa ikisi de ortadan bölünür (göz R2-30).
  const below = large || d.phone;
  const owner = sahip ? <Text style={[s.quiet, !below && s.rowOwner]} testID="hasta-seridi-sahip">{sahip}</Text> : null;
  // ── Seçili hasta var → üstte tek satır + içerik ─────────────────────────────
  return (
    <>
      <View style={s.gate}>
        <Pressable style={s.gateRow} onPress={() => setAcik((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: acik }}
          accessibilityLabel={t("hasta.kapi.degistirEtiketi", { tekil: S.tekil, name: selectedPatient.name })}>
          {tintIcon(isResearcher ? <SampleIcon hint={selectedPatient.species} /> : <SpeciesIcon species={selectedPatient.species} />, colors.accent, d.control.icon + 3)}
          <Text style={[s.quiet, s.fill]}>
            <Text style={s.selectedName}>{selectedPatient.name}</Text>
            {ayrinti ? ` · ${ayrinti}` : null}
            {below && owner ? <>{"\n"}{owner}</> : null}
          </Text>
          {below ? null : owner}
          {tintIcon(acik ? <ChevronUp /> : <ChevronDown />, colors.textSecondary, d.control.icon)}
        </Pressable>
        {pickerInContent ? null : secici}
      </View>
      {content(secici)}
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    quiet: { color: colors.textSecondary, fontSize: d.type.body - 1 },
    gate: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel },
    gateRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center",
      gap: d.space.md,
      minHeight: d.control.main,
      paddingVertical: d.space.sm,
      paddingHorizontal: d.layout.pad,
    },
    gateMain: { flex: 1, minWidth: 150, flexDirection: "row", alignItems: "center", gap: d.space.md },
    gateTitle: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    gateHint: { color: colors.textSecondary, fontSize: d.type.small },
    steps: { gap: 2 },
    selectedName: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, maxWidth: "100%" },
    actionsPhone: { width: "100%", flexWrap: "nowrap" },
    actionsStacked: { flexDirection: "column", alignItems: "stretch" },
    picker: {
      gap: d.space.md,
      padding: d.space.md,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.panel,
      backgroundColor: colors.surfaceAlt,
    },
    pickerHead: { flexDirection: "row", alignItems: "flex-end", gap: d.space.sm },
    pickerTitle: { color: colors.text, fontSize: d.type.body, fontWeight: "600", paddingVertical: d.space.md },
    list: { maxHeight: d.control.main * 6.5 },
    listFull: {},
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min, paddingVertical: d.space.sm, paddingHorizontal: d.space.sm },
    rowText: { flex: 1, minWidth: 0, flexDirection: d.phone ? "column" : "row", flexWrap: "wrap", columnGap: d.space.sm, alignItems: d.phone ? "flex-start" : "center" },
    rowName: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    rowOwner: { flexShrink: 1, maxWidth: "45%", textAlign: "right" },
    similar: { paddingTop: d.space.md, paddingHorizontal: d.space.sm, fontWeight: "600" },
  });

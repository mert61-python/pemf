// Author: mertaygn, cglrgrkn
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Lightbulb, ListChecks, PawPrint, Plus, Unplug } from "lucide-react-native";
import { type AgeUnit, PatientForm, type PatientField, type PatientFieldName } from "@/components/domain/PatientForm";
import { SpeciesIcon } from "@/components/domain/SpeciesIcon";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { List, ListGroupHeader, ListRow, ListSkeleton } from "@/components/ui/ListRow";
import { ListToolbar, SearchField, TOOLBAR_COMPACT, ToolbarButton, useLandscapeList } from "@/components/ui/ListToolbar";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { DeleteAllRow, SelectBar, SelectionPanel } from "@/components/ui/SelectBar";
import { Tabs } from "@/components/ui/Tabs";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useRetryOnReconnect } from "@/hooks/useRetryOnReconnect";
import { useSidePanel } from "@/hooks/useSidePanel";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { ageLabel, ageYears, yearsFromMonths } from "@/utils/ageRecord";
import { decimalText } from "@/utils/driveInputs";
import { duzenlemePayloadu } from "@/utils/patientUpdate";
import { dropHeldForm, holdFormOnLeave, registerOpenForm, takeHeldForm, type PatientFormDraft } from "@/utils/heldPatientForm";
import type { Patient, RouteKey } from "@/types/domain";
import { useToast } from "@/components/ui/ToastProvider";
import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useAcikForm } from "@/tutorial/openForm";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { useUserMode } from "@/context/UserModeContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { isDesktopHost } from "@/services/desktopSession";
import { backendBuMakinede } from "@/services/backendPlace";
import { useAuth } from "@/context/AuthContext";
import { canAccess, gecmisSekmeleri } from "@/config/access";
import { type HastaBilgisi, PatientPage } from "@/components/domain/PatientPage";
import { gecmisHastaSuzgeciIste } from "@/utils/pastPatientFilter";
import { adTekMi } from "@/utils/sessionPatient";
import {
  canChooseScope,
  eklemeKimlikIstemiMetni,
  effectiveScope,
  inScope,
  kimlikIstemiMetni,
  kimlikIstemi,
  silmeKimlikIstemiMetni,
  silinebilir,
  silinmeyecekNotu,
  baskaHekimSilmeMetni,
} from "@/utils/patientScope";
import { splitBySearch } from "@/utils/searchTier";
import { liveSessionPatient, type SessionPatientView } from "@/utils/liveSession";
import { useLock } from "@/hooks/useLock";
import { useMultiPick } from "@/hooks/useMultiPick";
import { useTapGuard } from "@/hooks/useTapGuard";
import { hastaninSonAnalizi, hastayaGoreSonAnaliz, kapsamda, sonAnalizOzeti, type AnalizKaydi } from "@/utils/lastResult";
import { TOPLU_SILME_ONAYI } from "@/services/bulkDelete";
import { adVeSahip, secilenHasta } from "@/utils/patientIdentity";
import { deletionWording } from "@/utils/deletionWording";
import { profilSozlugu } from "@/utils/profileTerms";
import { speciesLabel, speciesNames, type SpeciesKey } from "@/utils/species";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { eslesmeDinle, eslesmeGerekliMi } from "@/services/pairingState";
import { startJob } from "@/services/toastBridge";

const SAVE_JOB = "patient-save";
/** `apiPost`un yanıt gelmeyince döndürdüğü değer; sunucunun kendi `status: "error"` yanıtıyla karışmasın diye kimliğiyle tanınır. */
const NO_ANSWER: { status: string; patient_id?: string } = { status: "error" };

const BOS_FORM: Record<"id" | PatientFieldName, string> = {
  id: "", name: "", species: "", breed: "", age: "", weight: "", owner: "", vet_contact: "", owner_email: "",
};

/** UX-025: "Veteriner iletişim telefonu" veteriner profilinde anlamsız (kendisi) → gizli; ev sahibinde KALIR. Gizli alanın kayıtlı değeri
 *  düzenlemede korunur (değişmeyen alan gönderilmez — `duzenlemePayloadu`). */
export function gorunurAlan(ad: PatientFieldName, p: { veteriner: boolean }): boolean {
  return !(p.veteriner && ad === "vet_contact");
}

const ondalik = (n: number): string => String(n).replace(".", String(i18n.language).startsWith("tr") ? "," : "."); // TR ondalık virgül

/** "28 kg" · "4,2 kg"; sayı değilse (eski kayıt) aynen; boşsa "". */
export function kiloMetni(kilo: string | undefined): string {
  if (!kilo) return "";
  const n = Number(String(kilo).replace(",", "."));
  return i18n.t("hasta.kart.kiloDeger", { kilo: Number.isFinite(n) ? ondalik(n) : kilo });
}

/** UX-012: listede yaş okunur — kayıt YIL (ondalık); 1 yaşından küçükse ay ("4 ay"), değilse "2,5 yaş" (Y806); okunamayan eski kayıt aynen. */
export function yasMetni(yas: string | undefined): string {
  return ageLabel(i18n.t, yas, ondalik);
}

/** INC-E-25 (2) (E-G5H-2 / PUI-5): düzenleme formu kayıtlı yaşı KARTLA AYNI birimde açar — 1 yıldan küçük ve ay karşılığı BİREBİR geri
 *  dönen değer (`0.33` ↔ 4 ay) "4 + ay"; dönmeyen eski değer (ör. 0.4) ve 1 yaş üstü YIL kalır (kaydetmede sessizce yuvarlanmasın).
 *  Eskiden birim hep "yıl"a sıfırlanıyordu → kart "4 ay" derken form "0.33"; "ay"a basan kullanıcı yaşı ≈ 10 güne indiriyordu.
 *  Birimiyle yazılmış eski kayıt ("2 yıl") sayısıyla açılır: kutunun yanında birim zaten yazar, metin "yaş aralığı" hatasıyla kaydı kilitliyordu. */
export function kayitliYasFormu(yas: string): { deger: string; birim: AgeUnit } {
  const n = ageYears(yas);
  if (n === null) return { deger: yas, birim: "yil" };
  const deger = Number.isFinite(Number(yas.replace(",", "."))) ? yas : String(n);
  if (n <= 0 || n >= 1) return { deger, birim: "yil" };
  const ay = Math.round(n * 12);
  return ay >= 1 && yearsFromMonths(ay) === n ? { deger: String(ay), birim: "ay" } : { deger, birim: "yil" };
}

/** Bu en ve üstünde listede bilgi sütunları (Sahip · Kilo · Yaş) durur; altında satır ad + türden ibarettir, bilgiler hastanın sayfasında. */
export const COLUMNS_MIN = 620;
/** SHP-12 d: "Kedi · Tekir"; boş alan yazılmaz. Tür etkin dilde ("Cat"), ırk yazıldığı gibi. */
export const turIrk = (p: Pick<Patient, "species" | "breed">): string => [speciesLabel(i18n.t, p.species), String(p.breed ?? "").trim()].filter(Boolean).join(" · ");
const kayitAnahtari = (p: Patient): string => p.id || p.name || "";

/** Süren seansın hastasını ekranı yeniden çizdirmeden tutar: canlı durum saniyede bir değişir, liste uzun olabilir. */
function LiveSessionPatientProbe({ onChange }: { onChange: (patient: SessionPatientView) => void }) {
  const { snapshot } = useLiveData();
  useEffect(() => { onChange(snapshot?.activeTreatment?.isActive ? liveSessionPatient(snapshot) : { name: "" }); }, [snapshot, onChange]);
  return null;
}

export function PatientScreen() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { contentWidth } = useResponsive();
  /** Seçilen hasta / form / seçilenler listenin SAĞINDA mı (geniş ekran), yoksa kendi penceresinde / tek başına mı? */
  const yanda = useSidePanel();
  const { showToast } = useToast();
  const {
    navigateTo, setSelectedPatient, silinenHastayiBirak, refreshSelectedPatient, selectionMark, yeniKayitIste, yeniKayitIstegiOku, yeniKayitDonusu,
  } = useAppNav();
  // INC-D-65 (Y701): SİLİNEN hayvan seçili kalmaz — kalsaydı sonraki analiz / seans silinmiş kimliğe yazılırdı. Karar silme BİTTİĞİNDEKİ
  // seçime bakar (istek sürerken başka hasta seçildiyse o kalır); anahtar listeninkiyle aynı (kimlik, kimliksiz eski kayıtta ad).
  // INC-A-71 (4): seçim bağlamda düşer — istek sürerken tanıtım açıldıysa bu ekran çoktan sökülmüştür, gerçek seçim yine düşmeli.
  // H4-D.2: kayıt listeden de sunucunun yeni listesi beklenmeden düşer — yenileme isteği düşünce silinen hastanın sayfası "Seans başlat" ile
  // açık kalıyordu. Kapı: __tests__/PatientScreen.H4D2.deletedLeavesList.test.tsx
  const dropDeleted = (silinenler: readonly string[] | "hepsi") => {
    silinenHastayiBirak?.(silinenler);
    setPatients((liste) => (silinenler === "hepsi" ? [] : liste.filter((p) => !silinenler.includes(kayitAnahtari(p)))));
  };
  const { userMode, isExpert, isResearcher } = useUserMode();
  // SG.G1 / G2: kapsam düğmelerinin dili profile göre (araştırmada "Tüm Ekip" / "Benim Örneklerim"; veteriner metinleri AYNEN).
  const evSahibi = userMode === "pet_owner";
  const arastirmaProfili = !!isResearcher || userMode === "researcher";
  // UX-058: ev sahibinde ekran dili "Hayvanlarım" — profil sözlüğünün sahip dalı klinik EKRAN metinlerini paylaşıyordu ("Yeni Hasta Kaydı",
  // "Henüz hasta kaydı yok", "Hasta veya sahip ara"); bu ekranın metinleri burada ezilir (sözlük dosyası tablo dışı — K-e24).
  const SK0 = profilSozlugu({ petOwner: evSahibi, researcher: arastirmaProfili });
  const SK = evSahibi
    ? { ...SK0, yeniKayit: t("hasta.sozluk.sahip.ekle"), bosListe: t("hasta.sozluk.sahip.bos"), araEtiketi: t("hasta.sozluk.sahip.araEtiketi"), araYer: t("hasta.sozluk.sahip.araYer") }
    : SK0;
  const deletion = deletionWording({ petOwner: evSahibi, researcher: arastirmaProfili }); // BG61
  const { session } = useAuth();
  // ⚠️ DENETİM 2026-08-09 (Tier 1): kimlik AKTİF OPERATÖRDÜR, giriş e-postası değil.
  // Klinik tek Supabase hesabını paylaşıyor → her hasta aynı hesaba damgalanıyor ve
  // "Benim Hastalarım / Tüm Klinik" ayrımı (çoklu-operatör özelliğinin tüm amacı) anlamsız kalıyordu.
  const op = useOperatorOptional();
  const myEmail = (op ? op.operatorEmail : (session?.email || "")).toLowerCase();
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("hekim seçin" DEMEZ).
  const kimlikDbOkunamiyor = Boolean(op?.kimlikDbOkunamiyor);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [isAdding, setIsAdding] = useState(() => yeniKayitIstegiOku?.() ?? false); // BG24: "+ Hasta ekle" ile gelindiyse form açık
  /**
   * H4-2.2: açık formun kimliği — form açılınca, kapanınca ve ekran sökülünce değişir. Kayıt yanıtı geç gelirse yalnız KENDİ formunu kapatır
   * (arada açılan başka hastanın formu yerinde kalır). `returnTo`: "Hayvan Ekle"yi isteyen ekran (DA-46) — yalnız o formun kaydı döndürür.
   */
  const formKey = useRef<object>({});
  /** Kilitte / operatör değişince / oturum bitince kapanan form — yazanın kimliği gelince açılır. */
  const lockDraft = useRef<PatientFormDraft | null>(null);
  const returnTo = useRef<{ key: object; route: RouteKey } | null>(null);
  const listTaps = useTapGuard();
  const account = useRef(session?.email);
  account.current = session?.email;
  useEffect(() => {
    const route = yeniKayitDonusu?.();
    if (route) returnTo.current = { key: formKey.current, route };
    yeniKayitIste?.(false);
    return () => {
      holdFormOnLeave(account.current); // YE-1: açık form okuyucusu bu etkiden SONRA kayıtlıdır, sökülürken hâlâ yerindedir
      formKey.current = {};
    };
    // Yalnız açılışta: istek tek kullanımlık.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useAcikForm(isAdding); // INC-A-71 (1): form açıkken tanıtım önce sorar
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Klinik-ici gorunum: "mine" = benim kaydettiklerim (+ sahipsiz eski kayitlar), "all" = tum klinik.
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  /** KP-5 · 17: sunucunun 503 gerekçesi (DB'siz kip: erişimsiz Windows hesabı / veritabanı açılamıyor — sunucu istek dilinde yazar).
   *  Boşsa genel "yüklenemedi / bağlantıyı kontrol edin" iletisi (sunucuya ulaşılamadı ya da gerekçesiz hata). */
  const [loadErrorDetail, setLoadErrorDetail] = useState("");
  /** HU-242.2 (b) (LE2-2): eşleştirilmemiş telefonda liste "Bağlantıyı kontrol edin" diyordu (yanıltıcı — bağlantı var, eksik olan kod).
   *  Sinyal (`eslesmeDurumu`) listeden SONRA da gelebilir → dinlenir (geç gelen veri); eşleşme tamamlanınca liste kendiliğinden yüklenir. */
  const [eslesmemis, setEslesmemis] = useState(eslesmeGerekliMi);
  const [saving, setSaving] = useState(false);
  // UX-012: yaş birimi (kayıt HER ZAMAN yıl, ondalık). Seçili tür çipi metinden türetilir (`turKipiBul`) — ayrı durum yok.
  const [yasBirimi, setYasBirimi] = useState<AgeUnit>("yil");

  const [form, setForm] = useState(BOS_FORM);
  // ⚠️ LOST-UPDATE SAVUNMASI (denetim 2026-08-30): düzenlemeye başlarkenki ORİJİNAL değerler.
  // Kaydederken yalnız DEĞİŞEN alanlar gönderilir → backend field-merge dokunulmayan alanı korur.
  // İki cihaz aynı hastayı farklı alanlarda düzenlerse biri diğerini SİLMEZ. Tüm-form göndermek
  // (eski davranış) B'nin bayat değerini A'nın yeni değerinin üstüne yazıyordu.
  const [editBaseline, setEditBaseline] = useState<Record<string, string>>({});
  /** Kutunun altında yazan hatalar (s. 17); alan değişince o alanınki kalkar. */
  const [hatalar, setHatalar] = useState<Partial<Record<PatientFieldName, string>>>({});
  const girdiler = useRef<Partial<Record<PatientFieldName, TextInput | null>>>({});
  // UX-040 (önerilen (b) — YENİ SÜTUN / GÖÇ YOK): araştırma ÖRNEK formu mevcut sütunlara eşlenir — Örnek adı → name · Örnek türü →
  // species · Hücre hattı / fantom kodu → breed · Grup [Deney / Kontrol] → owner · Not → vet_contact. Yaş / kilo / e-posta YOK (petri
  // kartındaki "Kilo: - kg"); kayıt tarihi sunucunun (created_at), formda girilmez.
  const turSecenegi = (anahtar: string, tur: SpeciesKey) => ({ anahtar, etiket: speciesLabel(t, speciesNames(tur)[0]), esler: speciesNames(tur), simge: <SpeciesIcon species={speciesNames(tur)[0]} /> });
  const turSecenekleri = arastirmaProfili
    ? [turSecenegi("petri", "petri"), turSecenegi("fantom", "phantom"), turSecenegi("doku", "tissue")]
    : [turSecenegi("kedi", "cat"), turSecenegi("kopek", "dog")];
  // UX-040: araştırmada Grup için hızlı seçim ("Diğer" ile başka grup adı yazılır).
  const grupSecenekleri = [
    { anahtar: "deney", etiket: t("hasta.form.grupDeney"), esler: [t("hasta.form.grupDeney", { lng: "tr" }), t("hasta.form.grupDeney", { lng: "en" })] },
    { anahtar: "kontrol", etiket: t("hasta.form.grupKontrol"), esler: [t("hasta.form.grupKontrol", { lng: "tr" }), t("hasta.form.grupKontrol", { lng: "en" })] },
  ];
  const tumAlanlar: PatientField[] = arastirmaProfili ? [
    { ad: "name", etiket: t("hasta.form.ornekAdEtiketi"), yer: t("hasta.form.ornekAdYer") },
    { ad: "species", etiket: t("hasta.form.ornekTurEtiketi"), yer: t("hasta.form.ornekTurYer"), secenekler: turSecenekleri },
    { ad: "breed", etiket: t("hasta.form.hucreHattiEtiketi"), yer: t("hasta.form.hucreHattiYer") },
    { ad: "owner", etiket: t("hasta.form.grupEtiketi"), yer: t("hasta.form.grupYer"), secenekler: grupSecenekleri },
    { ad: "vet_contact", etiket: t("hasta.form.notEtiketi"), yer: t("hasta.form.notYer") },
  ] : [
    // INC-E-24: ev sahibinde kalıcı ad etiketi (UX-115 ile hep ekranda) "Hayvan adı".
    { ad: "name", etiket: evSahibi ? t("hasta.form.sahip.adEtiketi") : t("hasta.form.adEtiketi"),
      yer: evSahibi ? t("hasta.form.sahip.adYer") : t("hasta.form.adYer") },
    { ad: "species", etiket: t("hasta.form.turEtiketi"), yer: t("hasta.form.turYer"), secenekler: turSecenekleri },
    { ad: "breed", etiket: t("hasta.form.irkEtiketi"), yer: t("hasta.form.irkYer") },
    { ad: "age", etiket: t("hasta.form.yasEtiketi"), yer: t("hasta.form.yasYer"), klavye: "numeric" },
    { ad: "weight", etiket: t("hasta.form.kiloEtiketi"), yer: t("hasta.form.kiloEtiketi"), klavye: "numeric", birim: "kg" },
    { ad: "owner", etiket: t("hasta.form.sahipEtiketi"), yer: t("hasta.form.sahipYer") },
    { ad: "vet_contact", etiket: t("hasta.form.vetTelEtiketi"), yer: t("hasta.form.vetTelYer"), klavye: "phone-pad" },
    { ad: "owner_email", etiket: t("hasta.form.sahipEpostaEtiketi"), yer: t("hasta.form.sahipEpostaYer"), klavye: "email-address", eposta: true },
  ];
  const formAlanlari = tumAlanlar.filter((a) => gorunurAlan(a.ad, { veteriner: isExpert && !arastirmaProfili }));
  // INC-E-24 (Y647): formun başlığı · zorunlu alan hatası · kayıt bildirimi profile göre — klinik metni ("Yeni Hasta Ekle", "Hasta Adı")
  // araştırmaya ("Örnek") ve ev sahibine ("Hayvan") sızmaz. Veteriner metinleri AYNEN. Tam anahtarlar (şablon dizgisi yok — tsc / i18n defteri).
  const FM = arastirmaProfili
    ? { ekle: t("hasta.form.arastirma.ekleBaslik"), duzenle: t("hasta.form.arastirma.duzenleBaslik"), doldurun: t("hasta.form.arastirma.doldurun"),
        adEksik: t("hasta.form.arastirma.adEksik"), turEksik: t("hasta.form.arastirma.turEksik"), kaydedildi: t("hasta.form.arastirma.kaydedildi"), guncellendi: t("hasta.form.arastirma.guncellendi") }
    : evSahibi
      ? { ekle: t("hasta.form.sahip.ekleBaslik"), duzenle: t("hasta.form.sahip.duzenleBaslik"), doldurun: t("hasta.form.sahip.doldurun"),
          adEksik: t("hasta.form.sahip.adEksik"), turEksik: t("hasta.form.turEksik"), kaydedildi: t("hasta.form.sahip.kaydedildi"), guncellendi: t("hasta.form.sahip.guncellendi") }
      : { ekle: t("hasta.form.ekleBaslik"), duzenle: t("hasta.form.duzenleBaslik"), doldurun: t("hasta.form.doldurun"),
          adEksik: t("hasta.form.adEksik"), turEksik: t("hasta.form.turEksik"), kaydedildi: t("hasta.form.kaydedildi"), guncellendi: t("hasta.form.guncellendi") };
  // INC-E-25 (3) (PUI-3): "Diğer" basıldığı anda seçili görünür — alan boşken etkin çip metinden türetilemez, seçim ayrı tutulur.
  const [digerAlan, setDigerAlan] = useState<PatientFieldName | null>(null);

  /** Formu kapat ve boşalt (kayıt sonrası · İptal · kilit). */
  const formuKapat = () => {
    formKey.current = {};
    setIsAdding(false);
    setEditingId(null);
    setForm(BOS_FORM);
    setYasBirimi("yil");
    setDigerAlan(null);
    setHatalar({});
  };
  // DA-35 (K-d51): kilitte ya da operatör değişince form KAPANIR — hasta / sahip bilgisi kilitli ekranda, başka hekimin önünde kalmaz.
  // Yazılanlar kaybolmaz: AYNI kişi dönünce form bıraktığı gibi açılır. Kimlik ekrandan geç gelirse ("" → hekim) form yerinde kalır.
  const formKimligi = useRef(myEmail);
  const openForm = (): PatientFormDraft | null => (isAdding
    ? { identity: myEmail, key: formKey.current, editingId, form, baseline: editBaseline, ageUnit: yasBirimi, otherSpecies: digerAlan === "species" } : null);
  const openDraft = (taslak: PatientFormDraft) => {
    formKey.current = taslak.key;
    setEditingId(taslak.editingId);
    setForm({ ...BOS_FORM, ...taslak.form });
    setEditBaseline(taslak.baseline);
    setYasBirimi(taslak.ageUnit);
    setDigerAlan(taslak.otherSpecies ? "species" : null);
    setHatalar({});
    setIsAdding(true);
  };
  // BG81: oturum istem dışı biterse o ANKİ form okunur (tanıtımın örnek formu değil).
  useEffect(() => {
    const drawn = formKey.current;
    return registerOpenForm(() => {
      // Kaydedilip kapanan form, ekran yeniden çizilmeden sökülürse açık sayılmaz.
      const draft = tanitimDeposu.durum().acik ? null : (formKey.current === drawn ? openForm() : null) ?? lockDraft.current;
      return draft && { profile: userMode, draft };
    });
  });
  useEffect(() => {
    // Oturum bitince yarım kalan form: yazanın kimliği gelince açılır (operatörlü cihazda PIN'den sonra; aşağıdaki kimlik etkisi).
    const back = takeHeldForm(session?.email, userMode);
    // «Yeni kayıt» istenerek gelindiyse yarım DÜZENLEME öne geçmez, sırasını bekler.
    if (back?.identity === myEmail && !(isAdding && back.editingId)) openDraft(back);
    else lockDraft.current = back;
    // Yalnız açılışta: tutulan form bir kez verilir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const once = formKimligi.current;
    formKimligi.current = myEmail;
    if (once === myEmail) return;
    if (once) {
      const open = openForm();
      lockDraft.current = open && { ...open, identity: once };
      formuKapat();
      return;
    }
    const draft = lockDraft.current; // her düşüşte yeniden yazılır: hekim doğrudan değişip geri dönse de eskisi kalmaz
    if (draft?.identity === myEmail && !isAdding) openDraft(draft);
    // Yalnız kimlik değişiminde: formun o anki hâli saklanır, form değişince yeniden çalışmaz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myEmail]);

  /** Listeyi sunucudan okur ve ekrana yazar; okunamadıysa nedeni listenin yerinde görünür, null döner. */
  const readPatients = async (): Promise<Patient[] | null> => {
    let sunucuGerekcesi = "";
    const res = await apiGet<{ status: string, data: Patient[] }>("/patients", { status: "error", data: [] }, {
      onHttpError: (durum, detay) => { if (durum === 503 && detay) sunucuGerekcesi = detay; },
    });
    // ŞEKİL DOĞRULAMASI: `data` dizi gelmezse aşağıdaki `.filter`/`.map` çöker.
    if (res.status === "success" && Array.isArray(res.data)) {
      setPatients(res.data);
      return res.data;
    }
    setLoadErrorDetail(sunucuGerekcesi);
    setLoadError(true);
    return null;
  };
  const loadPatients = async () => {
    setLoading(true);
    setLoadError(false);
    await readPatients();
    setLoading(false);
  };

  useEffect(() => {
    loadPatients();
  }, []);
  useRetryOnReconnect(loadError, loadPatients); // bilgisayar geri gelince liste kendini yeniler

  useEffect(
    () =>
      eslesmeDinle((gerekli) => {
        setEslesmemis(gerekli);
        if (!gerekli) loadPatients(); // kodla eşleşildi → hastalar beklemeden gelir
      }),
    [],
  );

  const handleAddOrEditPatient = async () => {
    if (saving) return; // çift-tık koruması (mükerrer kayıt önleme)
    const show = startJob(SAVE_JOB, showToast); // GK6 YENİ-8: önceki denemenin hatası başarı iletisini yutmaz
    // Validasyon — TR ondalık virgülünü kabul et (3,5 → 3.5).
    const ageN = Number(String(form.age).replace(",", "."));
    // UX-012: "ay" seçiliyse yıla çevrilir (4 ay → 0.33); üst sınır yıl cinsinden 50. Yaş doz / seans hesabına GİRMEZ (kayıt + rapor).
    const yasYil = yasBirimi === "ay" ? yearsFromMonths(ageN) : ageN;
    const weightN = Number(String(form.weight).replace(",", "."));
    // INC-E-25 (4) (E-G5H-R1): denetim yalnız formda ÇİZİLEN alanlar için — araştırma ÖRNEK formu yaş / kilo / e-posta göstermez; kayıtlı
    // değeri geçersiz eski örnek ("2 yaş") ekranda olmayan bir kutu yüzünden hiç düzenlenemiyordu (değişmeyen gizli alan zaten gönderilmez).
    const cizili = new Set<string>(formAlanlari.map((a) => a.ad));
    const eksik = !form.name || !form.species;
    const yeniHatalar: Partial<Record<PatientFieldName, string>> = {
      ...(form.name ? null : { name: FM.adEksik }),
      ...(form.species ? null : { species: FM.turEksik }),
      ...(cizili.has("age") && form.age && (isNaN(ageN) || ageN < 0 || yasYil > 50) ? { age: t("hasta.form.yasAraligi") } : null),
      // BG19: 0 kg kayıt listede ve belirti formunda "kilo girilmiş" sayılıyordu.
      ...(cizili.has("weight") && form.weight && (isNaN(weightN) || weightN <= 0 || weightN > 200) ? { weight: t("hasta.form.kiloAraligi") } : null),
      // E-posta opsiyonel; girildiyse basit format kontrolü (rapor gönderimi için).
      ...(cizili.has("owner_email") && form.owner_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.owner_email.trim())
        ? { owner_email: t("hasta.form.gecersizEposta") } : null),
    };
    setHatalar(yeniHatalar);
    const ilk = formAlanlari.find((a) => yeniHatalar[a.ad]);
    if (ilk) {
      // Neden kutunun altında yazar. Dar ekranda o kutu görünen alanın dışında kalabilir → orada ayrıca bildirim.
      if (!yanda) show(eksik ? FM.doldurun : yeniHatalar[ilk.ad]!, "error");
      girdiler.current[ilk.ad]?.focus();
      return;
    }

    // ⚠️ A-61 (D2.70): hasta eklemek KİMLİK ister. Kayıtlı operatörlü cihazda kimse seçili değilken istek GÖNDERİLMEZ:
    // kimliksiz eklenen hasta sahipsiz yazılır ve kliniğin HER hekiminin "Benim" listesine düşerdi. Operatörsüz tek
    // hekimli klinikte kimlik oturum e-postasıdır (Kural 2 — engel yok).
    if (!editingId && !myEmail) {
      show(kimlikIstemi(eklemeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error");
      return;
    }

    // Ondalıkları nokta-normalize ederek gönder (backend/AI parse edebilsin).
    const normalized = { ...form, age: form.age ? String(yasYil) : "", weight: form.weight ? String(weightN) : "" };
    // ⚠️ LOST-UPDATE SAVUNMASI: düzenlemede YALNIZ değişen alanları gönder (bkz. editBaseline).
    // Karşılaştırma ham `form` üzerinden (baseline ham yüklendi); gönderim `normalized` (nokta).
    // Boşaltma da bir değişikliktir → boş gönderilir → backend o alanı temizler (kasıtlı silme).
    // Backend field-merge, GÖNDERİLMEYEN alanı korur → iki cihaz çakışmaz.
    const payload: Record<string, string> = editingId
      // UX-012: "ay" ile yazılan yaş ham metinle değil YIL karşılığıyla karşılaştırılır (36 ay = kayıtlı 3 yıl → değişmedi).
      ? duzenlemePayloadu(yasBirimi === "ay" ? { ...form, age: normalized.age } : form, editBaseline, normalized, editingId)
      // Yeni kayit: operator_email = giris yapan hekim (klinik-ici sahiplik). Duzenlemede DEGISMEZ.
      : { ...normalized, operator_email: myEmail };
    setSaving(true);
    const savedForm = formKey.current;
    const markBefore = selectionMark?.();
    let reason = "";
    let refused = false;
    const res = await apiPost<{ status: string; patient_id?: string }>("/patients", payload, NO_ANSWER,
      { gerekceyiCagiranGosterir: true, job: SAVE_JOB, onTimeout: () => {}, onHttpError: (_status, detail) => { refused = true; reason = detail || ""; } });
    setSaving(false);

    if (res.status === "success") {
      // UX-110 (PatientScreen kolu): ev sahibi YENİ hayvan ekleyince o hayvan SEÇİLİ olur — Teşhis'e dönünce "hayvanınızı seçin" demez
      // (+2 dokunuş). Düzenleme seçimi DEĞİŞTİRMEZ; klinik / araştırmada listeden eklemek de (hekim seçimi "Seans başlat"la yapar). 2.4.5 #12: Seans /
      // Teşhis / AI Pro istediği için eklenen hasta ya da örnek seçili döner — ekran onu yeniden sormaz.
      // H4-2.2: yanıt beklenirken başka hayvan seçildiyse ya da kişi değiştiyse o seçim ezilmez.
      if (!editingId && res.patient_id && selectionMark?.() === markBefore) {
        const added = secilenHasta({ ...normalized, id: res.patient_id });
        // INC-D-73 (1): seçimi kullanıcı yapmadı → kendiliğinden (INC-A-56): yalnız ev sahibi profilinde geçerli, Veteriner'e / Araştırma'ya geçmez.
        if (evSahibi) setSelectedPatient({ ...added, kendiliginden: "pet_owner" });
        else if (returnTo.current?.key === savedForm) setSelectedPatient(added);
      }
      // BG37: seçili hayvan düzenlenince seçim de tazelenir (veteriner telefonu / kilo eski kalmasın) — YANIT ANINDAKİ seçime bakılır.
      if (editingId) refreshSelectedPatient?.(secilenHasta({ ...normalized, id: editingId }));
      showToast(editingId ? FM.guncellendi : FM.kaydedildi, "success");
      loadPatients();
      // Kilitte ya da oturum bitince saklanan formun kaydı tamamlandı → kişi dönünce yeniden açılıp ikinci kez kaydedilmez.
      if (lockDraft.current?.key === savedForm) lockDraft.current = null;
      dropHeldForm(savedForm);
      if (formKey.current === savedForm) {
        formuKapat();
        listTaps.hold(); // BG92: "Kaydet"e çift basışın ikincisi, form kapanınca parmağın altına gelen karta gitmez
        if (returnTo.current?.key === savedForm) navigateTo(returnTo.current.route);
      }
    } else if (res === NO_ANSWER && !refused) {
      // TEL Y3: yanıt gelmedi (bağlantı koptu ya da süre doldu), kayıt yazılmış OLABİLİR. Liste yeniden okunur, form açık kalır.
      show(t("hasta.form.yanitGelmedi"), "error");
      loadPatients();
    } else {
      show(reason || t("hasta.form.islemHatasi"), "error"); // BG88: sunucunun gerekçesi ("diskte yer kalmadı …")
    }
  };

  const handleEdit = (p: Patient) => {
    const loaded = {
      id: p.id || "",
      name: p.name || "",
      species: p.species || "",
      breed: p.breed || "",
      age: String(p.age || ""), // eski önbellekte sayı olabilir
      weight: String(p.weight || ""),
      owner: p.owner || "",
      vet_contact: p.vet_contact || "",
      owner_email: p.owner_email || ""
    };
    // INC-E-25 (2): yaş kartla aynı birimde (ay kipinde karşılaştırma yıl karşılığıyla yapılır; değişmeyen yaş gitmez, eski "6 ay" metni kayıtta kalır).
    const yasFormu = kayitliYasFormu(loaded.age);
    // 2.4.5 #5: kutuda ondalık ayracı dilinki ("4,2"); karşılaştırma aynı yazımla yapılır → dokunulmayan yaş / kilo gönderilmez.
    const shown = { ...loaded, age: decimalText(yasFormu.deger), weight: decimalText(loaded.weight) };
    formKey.current = {};
    setForm(shown);
    setEditBaseline({ ...shown, age: yasFormu.birim === "ay" ? String(ageYears(loaded.age)) : shown.age });  // orijinal snapshot → kaydetmede diff için
    setYasBirimi(yasFormu.birim);
    setDigerAlan(null);
    setHatalar({});
    setEditingId(p.id ?? null);
    setIsAdding(true);
  };

  // TEL 8: silme süren seansı durdurmaz; hastası silinecekler arasındaysa onay bunu söyler. Canlı durum `seansHastasi`na yazılır, ekranı
  // her saniye yeniden çizdirmez (`LiveSessionPatientProbe`).
  const seansHastasi = useRef<SessionPatientView>({ name: "" });
  const seansHastasiniYaz = useCallback((p: SessionPatientView) => { seansHastasi.current = p; }, []);
  const suruyorNotu = (silinecek: Patient[]): string => {
    const { name, owner } = seansHastasi.current;
    const hit = !!name && silinecek.some((p) => p.name === name && (!owner || !p.owner || p.owner === owner));
    return hit ? ` ${t("hasta.sil.seansSuruyor", { ad: name })}` : "";
  };

  const handleDelete = async (id: string) => {
    // ⚠️ D2.72 (B-6.26 · Y92): tekil silme de YALNIZ kendi kaydına (kural `patientScope.silinebilir`, backend aynısını
    // jetondan uygular). Eskiden her görünen kartta "sil" başka hekimin kaydına istek gönderiyordu.
    /* istanbul ignore if -- ULASILAMAZ: kimliksizken liste boş, hasta sayfası çizilmez (D2.70 · Y103); kapı bilerek duruyor */
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    const hedef = patients.find((p) => p.id === id);
    if (!hedef || !silinebilir(hedef, silmeBaglami)) { showToast(baskaHekimSilmeMetni(!arastirmaProfili), "error"); return; }
    // platformConfirm = web-güvenli onay. (Alert.alert çoklu-buton WEB'de tetiklenmez → "Sil" onPress
    // hiç çalışmıyor, istek gitmiyordu → "hasta silme çalışmıyor". window.confirm'e düşer.)
    if (!(await platformConfirm(deletion.title, deletion.question(adVeSahip(hedef.name, hedef.owner, userMode)) + suruyorNotu([hedef]), t("ortak.sil"), { tehlikeli: true }))) return;
    // Sunucu: POST /api/patients/{id}/delete (Expo-uyumlu) veya DELETE /api/patients/{id}.
    // ⚠️ Y108 (S-B.5): 404 → bilgi + liste yenilenir (seans kartıyla aynı — D2.43). Sunucu «kayıt yok» ile «size ait değil»i ayırmaz, cümle
    // onundur. Diğer hatalarda sunucunun gerekçesi (428 kimlik, 500 arıza). Kapı: __tests__/patientDelete.Y108.web.test.tsx
    const hata = { yok: false, detay: "" };
    const res = await apiPost<{ status: string }>(`/patients/${id}/delete`, {}, { status: "error" },
      { silent: true, onHttpError: (_durum, detay, _govde, error) => { hata.yok = error.kind === "notFound"; hata.detay = detay || ""; } });
    if (res.status === "success" || res.status === undefined) {
      showToast(deletion.done, "success");
      dropDeleted([id]);
      loadPatients();
    } else if (hata.yok) {
      showToast(hata.detay, "info"); // Y108: başka cihazda / sekmede silinmiş olabilir → bilgi; liste yenilenir
      dropDeleted([id]);
      loadPatients();
    } else {
      showToast(hata.detay || deletion.failed, "error");
    }
  };

  const [sayiliyor, setSayiliyor] = useState(false); // okuma sürerken düğme döner, ikinci basış ikinci onay açmaz
  const handleDeleteAll = async () => {
    // ⚠️ Y106 (S-B.3): kayıtlı operatörlü klinikte kliniğin TAMAMINI silmek SEÇİLİ operatör ister (backend 428 der; iz onun
    // adına). Kimliksizken (kimse seçili değil / kilit sonrası) istek GÖNDERİLMEZ, onay penceresi bile açılmaz. Operatörsüz
    // klinikte `myEmail` oturum e-postasıdır (Kural 2). Kapı: __tests__/deleteAll.Y106.web.test.tsx
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    // Sayı, sunucunun sileceği kayıtlardır (`/patients` ile silme aynı profil koşulunda); ekrandaki arama ya da kapsam onu değiştirmez. Sormadan
    // önce yeniden okunur: liste açıkken telefondan eklenen hasta da silinir (GC-3). Okunamazsa kaç kaydın gideceği bilinmez, sorulmaz.
    setSayiliyor(true);
    const silinecek = await readPatients();
    setSayiliyor(false);
    if (!silinecek?.length) return;
    if (!(await platformConfirm(t("hasta.sil.tumuBaslik"), t("hasta.sil.tumuGovde", { count: silinecek.length }) + suruyorNotu(silinecek), t("hasta.sil.hepsiniSil"), { tehlikeli: true }))) return;
    // Backend (audit B-8.2) kazara toplu-silmeye karşı confirm ister.
    const res = await apiPost<{ status: string; vacuum_ok?: boolean }>(`/patients/delete_all`, { confirm: "DELETE_ALL" }, { status: "error" });
    if (res.status === "success") {
      showToast(t("hasta.sil.tumuSilindi"), "success");
      dropDeleted("hepsi");
      // ⚠️ D2.57 (B-3.109): silme GERÇEKLEŞTİ ama VACUUM düştüyse (disk dolu / G-Ç) bu AYRICA söylenir — silinen veri dosyanın boş
      // sayfalarında kalabilir. Eskiden backend bu durumda "error" dönüyor, ekran "başarısız" deyip listeyi yenilemiyordu.
      if (res.vacuum_ok === false) {
        showToast(t("hasta.sil.vacuumTamamlanamadi"), "info");
      }
      loadPatients();
    } else {
      showToast(t("hasta.sil.topluBasarisiz"), "error");
    }
  };

  // UX-024 (Y562): satıra dokununca HASTA SAYFASI (bilgi · son seanslar · son yapay zekâ sonucu · eylemler): geniş ekranda sağda, dar ekranda
  // pencerede. null → kapalı; kendiliğinden hiçbir hasta açılmaz ("Seans başlat" bakılmamış bir hastaya gitmesin).
  const [secilen, setAcikHasta] = useState<Patient | null>(null);
  // INC-D-69 (2) (Y103): kimlik düşünce (otomatik kilit) ya da operatör değişince açık sayfa KAPANIR — hasta / sahip adı kilitli ekranda kalmaz,
  // "Seans başlat" kimliksiz seçim kurmaz; aynı kişi geri gelince de kendiliğinden açılmaz.
  useEffect(() => { setAcikHasta(null); }, [myEmail]);
  // Ev sahibine seans / cihaz kaydı SIZMAZ: seans bölümü yalnız Geçmiş'te seanslar sekmesi olan profilde (`gecmisSekmeleri`, tek kaynak).
  const seanslarGorunur = gecmisSekmeleri(userMode).includes("seanslar");
  /** Listenin sütunları ve sayfanın satırları AYNI kaynaktan (araştırmada Grup / Not; klinikte Sahip (ev sahibinde yok) · Kilo · Yaş). */
  const sutunlar = (p: Patient): (HastaBilgisi & { genis?: boolean })[] =>
    arastirmaProfili
      ? [{ ad: t("hasta.form.grupEtiketi"), deger: p.owner ?? "", genis: true }, { ad: t("hasta.form.notEtiketi"), deger: p.vet_contact ?? "", genis: true }]
      : [
          // UX-058: ev sahibinin KENDİ hayvanında "Sahip: Belirtilmemiş / Demo" anlamsız — satır yalnız klinikte.
          ...(evSahibi ? [] : [{ ad: t("hasta.kart.sahipAdi"), deger: p.owner || t("hasta.kart.belirtilmemis"), genis: true }]),
          { ad: t("hasta.kart.kiloAdi"), deger: kiloMetni(p.weight) },
          { ad: t("hasta.form.yasEtiketi"), deger: yasMetni(p.age) },
        ];
  /** Klinikte tür / ırk adın altında; ev sahibinde ve araştırmada kendi satırında (s. 81, 118). */
  const hastaBilgileri = (p: Patient): HastaBilgisi[] =>
    [
      ...(evSahibi || arastirmaProfili
        ? [
            { ad: t("hasta.kart.turAdi"), deger: speciesLabel(t, p.species) },
            { ad: arastirmaProfili ? t("hasta.form.hucreHattiEtiketi") : t("hasta.form.irkEtiketi"), deger: p.breed ?? "" },
          ]
        : []),
      ...sutunlar(p),
    ].filter((b) => b.deger.trim());

  /** UX-024: hasta sayfası YALNIZ açıkken çizilir (kapanınca sökülür) — eylemler açık hastayla, kuralları aşağıdaki işlevlerde AYNEN. */
  const hastaSayfasi = (h: Patient) => {
    const ozet = sonAnalizOzeti(hastaninSonAnalizi(sonAnalizler, h), evSahibi);
    const esleme = { id: h.id, ad: h.name, adTek: adTekMi(patients, h.name), kayitliKimlikler: patients.map((p) => p.id) };
    /** Pencere önce kapanır (üstüne form / onay penceresi açılacak); sağ sütun yerinde kalır, silinen hastanınki kendiliğinden kapanır. */
    const pencereyiKapat = () => { if (!yanda) setAcikHasta(null); };
    return (
      <PatientPage
        key={kayitAnahtari(h)}
        {...esleme}
        yanda={yanda}
        arastirma={arastirmaProfili}
        tur={h.species}
        altBaslik={evSahibi || arastirmaProfili ? "" : turIrk(h)}
        bilgiler={hastaBilgileri(h)}
        sonAnaliz={ozet}
        kapsam={{ scope: etkinScope, myEmail }}
        onSeansBaslat={canAccess(userMode, "control") ? () => { setAcikHasta(null); handleStartSession(h); } : undefined}
        onDegerlendir={() => { setAcikHasta(null); setSelectedPatient(secilenHasta(h)); navigateTo("ai"); }}
        onTumSeanslar={seanslarGorunur ? () => {
          gecmisHastaSuzgeciIste({ ...esleme, kapsam: etkinScope === "all" ? "all" : "mine" });
          setAcikHasta(null);
          navigateTo("gecmis");
        } : undefined}
        onDuzenle={() => { pencereyiKapat(); handleEdit(h); }}
        onSil={() => { pencereyiKapat(); void handleDelete(h.id!); }}
        onClose={() => { if (!yanda) listTaps.hold(); setAcikHasta(null); }} // ✕'e çift basışın ikincisi alttaki hastayı açmasın
      />
    );
  };

  const handleStartSession = (p: Patient) => {
    // Seçili hastayı paylaş + Kontrol ekranına git (orada seans bu hastayla başlar).
    setSelectedPatient(secilenHasta(p));
    showToast(arastirmaProfili ? t("hasta.kontrolePaneliArastirma", { name: p.name }) : t("hasta.kontrolePaneli", { name: p.name }), "success");
    navigateTo("control");
  };

  // "Benim Hastalarım" = operator_email eşleşen VEYA sahipsiz (eski/migrasyon) kayıtlar → hiçbir hasta kaybolmaz.
  // "Tüm Klinik" = filtresiz. Oturum yoksa (myEmail boş) filtreleme yapılmaz (hepsi).
  // KVKK: ev sahibi profili "all" kapsamına ASLA çıkamaz (sekme de gizli — bu ikinci kapı,
  // ileride başka bir yerden setScope("all") çağrılırsa diye). Mantık utils/patientScope.ts'te.
  const etkinScope = effectiveScope(scope, { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  const scopedPatients = patients.filter(p => inScope(p, etkinScope, myEmail));
  /** Açık hastanın GÜNCEL kaydı: düzenlenince yenisi gösterilir; silinince ya da kapsam dışına çıkınca sayfa kapanır. */
  const acikHasta = secilen && (scopedPatients.includes(secilen) ? secilen : scopedPatients.find((p) => !!p.id && p.id === secilen.id) ?? null);
  // D2.72 · Y92: silme yetkisinin bağlamı (tek kaynak `silinebilir`). Kayıtlı operatör yoksa Kural 2.
  const silmeBaglami = {
    myEmail, operatorKayitli: (op?.operators?.length ?? 0) > 0, kapsam: etkinScope, isExpert,
    cihazEkrani: backendBuMakinede(), // Y349: başkasının ve sahipsiz kayıt yalnız cihazın kendi ekranından
  };
  const cihazDisi = silmeBaglami.operatorKayitli && !silmeBaglami.cihazEkrani;
  // ⚠️ DENETİM 2026-09-12 (sahip: "klinik ve benim ayrımı düzgün çalışıyor mu incele"):
  // burada `inScope`un KOPYASI vardı. İki kopya sessizce ayrışır — sekmedeki SAYI bir kuralı,
  // LİSTE başka bir kuralı uygularsa operatör "(3)" görüp 5 kayıt bulur (ya da tersi) ve
  // hangisinin doğru olduğunu bilemez. Tek kaynak: utils/patientScope.
  // ⚠️ Oturum yokken 0: sahiplik kıyaslanamıyorken "hepsi benim" demek yanlış olurdu.
  const mineCount = myEmail ? patients.filter((p) => inScope(p, "mine", myEmail)).length : 0;
  // ⚠️ DENETİM 2026-08-17: ham `toLowerCase()` Türkçe'de İ→'i'+U+0307 ürettiği için "İpek" kaydı
  // "ipek" ile ARANDIĞINDA bulunamıyordu (I→i de 'ı' vermiyordu). Tek kaynak: `splitBySearch` (BG13: önce tam, altında benzer yazılış).
  const found = splitBySearch(scopedPatients, search, (p) => [p.name, p.owner]);
  const matchedPatients = [...found.exact, ...found.similar];
  // PERFORMANS: liste sunucudan SAYFALANMADAN tümüyle geliyor ve ScrollView içinde `.map` ile
  // (sanallaştırma olmadan) render ediliyordu → birkaç yüz hastası olan klinikte her arama
  // tuşunda tüm kartlar yeniden render ediliyor, kaydırma takılıyordu. Backend'de sayfalama ucu
  // olmadığından (TreatmentHistory'deki `?limit&cursor` burada YOK) istemci tarafında artımlı
  // gösterim yapılır: kullanıcı "Daha fazla göster" ile açar. Arama kapsamı TÜM listede kalır.
  const PAGE = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE);
  useEffect(() => { setVisibleCount(PAGE); }, [search, scope]);
  const filteredPatients = matchedPatients.slice(0, visibleCount);
  const hiddenCount = matchedPatients.length - filteredPatients.length;
  const groups = [filteredPatients.slice(0, found.exact.length), filteredPatients.slice(found.exact.length)];
  // BG50: ev sahibinde sayı da liste gibi yalnız KENDİ hayvanları ("0 / 3 hayvan" kliniğin kayıtlarını söylüyordu, "Seç" boş listede duruyordu).
  const visibleTotal = evSahibi ? scopedPatients.length : patients.length;
  // YS2 e (B8, YG2 25-11): profilin TOPLAM kayıt sayısı ("2 hasta"); arama / kapsam süzgeci varsa "x / y hasta gösteriliyor".
  // Araştırmada "örnek". Kimliksizken (kayıt gösterilmez, Y103) sayı da yazılmaz.
  const arastirmaSayaci = !!isResearcher || userMode === "researcher";
  const sayacMetni = !myEmail
    ? null
    : matchedPatients.length === visibleTotal
      ? arastirmaSayaci
        ? t("hasta.liste.toplamArastirma", { count: visibleTotal })
        : evSahibi
          ? t("hasta.liste.toplamSahip", { count: visibleTotal }) // UX-058: "2 hayvan"
          : t("hasta.liste.toplam", { count: visibleTotal })
      : arastirmaSayaci
        ? t("hasta.liste.gosterilenArastirma", { gosterilen: matchedPatients.length, count: visibleTotal })
        : evSahibi
          ? t("hasta.liste.gosterilenSahip", { gosterilen: matchedPatients.length, count: visibleTotal })
          : t("hasta.liste.gosterilen", { gosterilen: matchedPatients.length, count: visibleTotal });

  // ── SON ANALİZ ÖZETİ (sahip isteği 2026-09-12: "pet owner için ne ekleyebiliriz") ──
  // "Mia'ya en son ne zaman baktırdım?" sorusunun tek bakışta cevabı.
  // ⚠️ YENİ BACKEND YOK: `/api/ai/log` zaten hasta adı + tarih + özet döndürüyor.
  // ⚠️ HATA SESSİZ: analiz geçmişi okunamazsa hasta listesi YİNE ÇALIŞIR (özet gizlenir).
  // Yardımcı bir bilgi yüzünden asıl ekranı düşürmek orantısız olurdu.
  const [sonAnalizler, setSonAnalizler] = useState<Map<string, AnalizKaydi>>(new Map());
  useEffect(() => {
    let iptal = false;
    (async () => {
      const y = await apiGet<{ data?: AnalizKaydi[] } | null>("/ai/log?limit=200", null);
      if (iptal || !y || !Array.isArray(y.data)) return;
      // ⚠️ KAPSAM SÜZGECİ ŞART (denetim 2026-09-12, KENDİ EKLEMEMDE bulundu):
      // `/api/ai/log` operatör süzgeci DESTEKLEMİYOR — TÜM kliniğin analizlerini döndürür.
      // Süzmeden kullanınca "Benim Hastalarım"daki bir kartın altında BAŞKA bir hekimin
      // analiz özeti görünüyordu. Bu, sahibin İş 7'de sorduğu "klinik/benim ayrımı düzgün
      // çalışıyor mu?" sorusunun tam konusu ve orada üç kopyayı tek kaynağa aldığım kuralın
      // ta kendisi — yeni kod onu atlamıştı. TEK KAYNAK: patientScope.inScope.
      setSonAnalizler(hastayaGoreSonAnaliz(y.data.filter((k) => kapsamda(k, etkinScope, myEmail))));
    })();
    return () => { iptal = true; };
    // ⚠️ `patients` BAĞIMLILIKTA: yeni bir analiz yapılıp bu ekrana dönüldüğünde liste
    // yeniden yüklenir (`loadPatients`) → özet de tazelenir. Boş bağımlılıkla yazılmış ilk
    // sürüm, analizden sonra ESKİ özeti göstermeye devam ediyordu (sessiz bayatlama).
  }, [patients, etkinScope, myEmail]);

  // ── TOPLU SİLME (sahip bildirimi 2026-09-12: "hasta veri tabanında da toplu sil butonu lazım") ──
  // ⚠️ "Tüm Hastaları Sil" İLE AYNI ŞEY DEĞİL: bu, operatörün SEÇTİKLERİNİ siler ve o yüzden
  // veteriner-kısıtına (isExpert) tabi değildir — kendi kayıtlarını seçip silmek olağan iştir.
  // ⚠️ Seçim yalnız EKRANDA GÖRÜNEN kayıtlara kapanır (bkz. useMultiPick "hayalet seçim"):
  // kapsam/arama değişince operatörün artık göremediği kayıtlar silinmez.
  const secim = useMultiPick<string>(filteredPatients.map(kayitAnahtari));
  // UX-079: boş listede (yüklendi, hata yok, HİÇ kayıt yok) "Seç" / "Tüm Hastaları Sil" ölü düğmedir → gizli; ileti + tek düğme ("Yeni … Kayıt").
  // ⚠️ Süzülmemiş toplam (`visibleTotal`) — kimliksizken / aramada liste boş GÖRÜNÜR ama kayıt vardır (Y106 akışı sürer).
  const listeDolu = !loading && !loadError && visibleTotal > 0;
  /** Sekmedeki sayı: liste henüz okunmadıysa ya da okunamadıysa "(0)" yazılmaz, sayı bilinmiyor. */
  const count = (n: number) => (loadError || (loading && patients.length === 0) ? "" : ` (${n})`);
  // INC-E-25 (1) (E-G5H-1 / PUI-2): liste BOŞALINCA (tümü silindi) Seç kipi kapanır — yoksa ilk yeni kayıtta ekran kendiliğinden seçim
  // kipinde, "Tüm Hastaları Sil" ile açılıyordu (SHP-12 d: yıkıcı düğme yalnız bilerek açılan kipte). (`loadPatients` yeniden yüklemede
  // listeyi boşaltmaz, hatada eskisini tutar → boş liste = gerçekten kayıt yok.)
  const listeBos = visibleTotal === 0;
  const { secimModu, secimModunuDegistir } = secim;
  useEffect(() => {
    if (listeBos && secimModu) secimModunuDegistir();
  }, [listeBos, secimModu, secimModunuDegistir]);
  const [siliniyor, setSiliniyor] = useState(false);

  const secilenleriSil = async () => {
    const secilenler = secim.seciliKimlikler.filter(Boolean);
    /* istanbul ignore if -- ULASILAMAZ: Sil düğmesi seçim boşken ve silinirken pasif */
    if (secilenler.length === 0 || siliniyor) return;
    // ⚠️ D2.72 (B-6.26 · Y92): istek YALNIZ silinebilen (kendi) kayıtlarla gider; dışarıda kalanların SAYISI onayda
    // söylenir. Eskiden "Tüm Klinik → Tümünü Seç" başka hekimlerin hastalarını isteğe koyuyordu (araştırma profili
    // "Tümünü Sil" kısıtını böyle dolanıyordu). Backend aynı kuralı jetondan uygular (karışık seçim → 403, hiçbiri).
    /* istanbul ignore if -- ULASILAMAZ: kimliksizken liste boş, seçim yalnız ekrandaki kayıtlara kapanır */
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    const kimlikler = secilenler.filter((k) => {
      const p = patients.find((x) => kayitAnahtari(x) === k);
      return !!p && silinebilir(p, silmeBaglami);
    });
    if (kimlikler.length === 0) { showToast(baskaHekimSilmeMetni(!arastirmaProfili), "error"); return; }
    const ok = await platformConfirm(
      deletion.selectedTitle,
      deletion.selectedQuestion(kimlikler.length, silinmeyecekNotu(secilenler.length - kimlikler.length, cihazDisi, !arastirmaProfili))
        + suruyorNotu(patients.filter((p) => kimlikler.includes(kayitAnahtari(p)))),
      t("ortak.sil"), { tehlikeli: true },
    );
    if (!ok) return;
    setSiliniyor(true);
    // TEK İSTEK, TEK TRANSACTION (bkz. api/patient_router.remove_patients_bulk):
    // N ayrı silme yarı yolda koparsa operatör hangi kayıtların gittiğini bilemezdi.
    const res = await apiPost<{ status: string; silinen?: number }>(
      "/patients/delete_bulk",
      { patient_ids: kimlikler, confirm: TOPLU_SILME_ONAYI },
      { status: "error" },
    );
    setSiliniyor(false);
    if (res.status === "success") {
      const n = res.silinen ?? kimlikler.length;
      showToast(
        n === kimlikler.length ? deletion.doneCount(n) : deletion.donePartly(n, kimlikler.length),
        "success",
      );
      dropDeleted(kimlikler);
      secim.temizle();
      loadPatients();
    } else {
      showToast(t("hasta.sil.topluBasarisizKisa"), "error");
    }
  };

  const secimiAc = () => { setAcikHasta(null); secim.secimModunuDegistir(); };
  const formuAc = () => setIsAdding(true);
  const lockOf = useLock();
  const yazmaKilidi = lockOf({ permission: "patient.write" });
  const kucuk = contentWidth < TOOLBAR_COMPACT;
  const yanTelefon = useLandscapeList();
  /** Kayıt hiç yok: araç satırında ekleme düğmesi durmaz, boş ekranın tek düğmesi odur (UX-079, s. 167). */
  const kayitYok = !loading && !loadError && !!myEmail && listeBos;
  /** Telefonda hayvan sahibi: ekleme düğmesi listenin altında, adıyla (s. 155). */
  const altaEkle = kucuk && evSahibi;

  const form_ = isAdding ? (
    <PatientForm
      title={editingId ? FM.duzenle : FM.ekle}
      fields={formAlanlari}
      values={form}
      errors={hatalar}
      onChange={(ad, deger) => { setForm((f) => ({ ...f, [ad]: deger })); setHatalar((h) => ({ ...h, [ad]: undefined })); }}
      ageUnit={yasBirimi}
      onAgeUnit={setYasBirimi}
      otherOpen={digerAlan}
      onOther={setDigerAlan}
      inputs={girdiler}
      saving={saving}
      submitLabel={saving ? t("hesap.operator.kaydediliyor") : editingId ? t("guncelleme.guncelle") : t("ayarlar.kaydet")}
      onSubmit={handleAddOrEditPatient}
      onCancel={formuKapat}
    />
  ) : null;

  const secilenler = filteredPatients.filter((p) => secim.secilimi(kayitAnahtari(p)));
  const sagSutun = form_ ?? (secim.secimModu ? (
    <SelectionPanel
      items={secilenler.map((p) => ({
        key: kayitAnahtari(p),
        title: p.name,
        subtitle: [turIrk(p), evSahibi || arastirmaProfili ? "" : p.owner ?? ""].filter(Boolean).join(" · "),
        icon: <SpeciesIcon species={p.species} />,
      }))}
      seciliSayi={secim.seciliSayi}
      onSil={secilenleriSil}
      siliniyor={siliniyor}
      silEtiketi={deletion.selectedTitle}
      testID="hasta-secim-cubugu"
    />
  ) : acikHasta ? hastaSayfasi(acikHasta) : null);
  const listeEni = yanda && sagSutun ? contentWidth - Math.min(d.layout.side, contentWidth * 0.45) - d.layout.gap : contentWidth;
  // Yan çevrik telefonda liste iki sütundur; sıra önce solda, sonra sağda sürer (s. 162).
  const yarilar = yanTelefon && !groups[1].length && groups[0].length > 1
    ? [groups[0].slice(0, Math.ceil(groups[0].length / 2)), groups[0].slice(Math.ceil(groups[0].length / 2))] : null;
  const sutunlu = !yanTelefon && listeEni >= COLUMNS_MIN * (d.control.min / 44);

  /** Sütunların sığmadığı yerde satırın ikinci satırı: hayvan sahibinde kilo / yaş, araştırmada grup, klinikte yalnız adı başka kayıtta da
   *  geçen hastanın sahibi (iki "Boncuk" karışmasın). */
  const darBilgi = (p: Patient): string[] =>
    sutunlu ? []
      : evSahibi ? [kiloMetni(p.weight), yasMetni(p.age)]
        : arastirmaProfili ? [p.owner ?? ""]
          : adTekMi(patients, p.name) ? [] : [p.owner ?? ""];

  const satir = (p: Patient) => {
    const anahtar = kayitAnahtari(p);
    // Tüm Klinik görünümünde kaydı hangi hekimin oluşturduğu; kendi kaydında yazılmaz (her satırda yinelenen e-posta listeyi uzatıyordu).
    const kaydeden = etkinScope === "all" && p.operator_email && p.operator_email.toLowerCase() !== myEmail ? t("hasta.kart.kaydeden", { eposta: p.operator_email }) : "";
    const bilgiler = sutunlar(p);
    const ortak = {
      title: p.name,
      subtitle: [turIrk(p), ...darBilgi(p), kaydeden].filter(Boolean).join(" · ") || undefined,
      icon: <SpeciesIcon species={p.species} />,
      meta: sutunlu && bilgiler.some((b) => b.deger) ? (
          <View style={s.columns} testID={`hasta-bilgi-${anahtar}`}>
            {bilgiler.map((b) => (
              <View key={b.ad} style={b.genis ? s.wideColumn : s.column}>
                {b.deger ? (
                  <>
                    <Text style={s.columnLabel}>{b.ad}</Text>
                    <Text style={s.columnValue} numberOfLines={2}>{b.deger}</Text>
                  </>
                ) : null}
              </View>
            ))}
          </View>
        ) : undefined,
    };
    // key kayıt kimliği (sıra no değil) — silme / eklemede doğru DOM farkı.
    // Seçim kipinde satırın bütünü SEÇER, sayfa açmaz (iki eylem aynı dokunuşa bindirilmez).
    if (secim.secimModu) {
      const secili = secim.secilimi(anahtar);
      return (
        <ListRow
          key={anahtar}
          {...ortak}
          checked={secili}
          selected={secili}
          onPress={() => secim.degistir(anahtar)}
          accessibilityLabel={t("hasta.liste.secimEtiketi", { name: p.name })}
          testID={`hasta-secim-${anahtar}`}
        />
      );
    }
    return (
      <ListRow
        key={anahtar}
        {...ortak}
        chevron={!isAdding}
        selected={isAdding ? !!p.id && p.id === editingId : yanda && p === acikHasta}
        // Sağda form açıkken satır basılmaz: form önce kaydedilir ya da kapatılır (yazılanlar sessizce kaybolmasın).
        onPress={isAdding ? undefined : () => setAcikHasta(p)}
        accessibilityLabel={seanslarGorunur ? t("hasta.sayfa.acEtiketi", { name: p.name }) : t("hasta.sayfa.acEtiketiSeanssiz", { name: p.name })}
        testID={`hasta-kart-${anahtar}`}
      />
    );
  };

  const sayac = !loading && !loadError && sayacMetni ? <Text style={s.counter} testID="hasta-sayac">{sayacMetni}</Text> : null;
  const suzulmus = matchedPatients.length !== visibleTotal;

  return (
    <Page side={yanda ? sagSutun : undefined} stickySide testID="hastalar">
      <LiveSessionPatientProbe onChange={seansHastasiniYaz} />
      {/* Dar ekranda form kendi sayfası gibidir: liste altında durmaz, alanlar en üstten başlar (s. 142). */}
      {!yanda && form_ ? form_ : (
        <>
          {/* SHP-12 d: sayfa başlığını kabuğun üst çubuğu yazar; ekranın kendi başlığı yok. SHP-13 b: araç satırı SARAR. */}
          {secim.secimModu ? (
            <SelectBar
              seciliSayi={secim.seciliSayi}
              hepsiSecili={secim.hepsiSecili}
              onTumunuSec={secim.tumunuSec}
              onTemizle={secim.temizle}
              onSil={secilenleriSil}
              onVazgec={secim.secimModunuDegistir}
              siliniyor={siliniyor}
              gizliSayi={hiddenCount}
              silEtiketi={deletion.selectedTitle}
              silPanelde={yanda}
              testID="hasta-secim-cubugu"
            />
          ) : (
            <ListToolbar
              // Klinik-içi görünüm: hekim varsayılan kendi hastalarını görür, isterse tüm kliniğe geçer.
              // ⚠️ KVKK 2026-08-08: "Tüm Klinik" EV SAHİBİNE KAPALI. Hasta DB'si aynı makinede profiller arasında PAYLAŞILDIĞINDAN
              // ev sahibi sekmeye basıp kliniğin tüm hasta listesini (sahip adı/iletişim = kişisel veri) görebilirdi. Ev sahibi YALNIZ
              // kendi kayıtlarını görür — `scope` "mine"da kilitli.
              tabs={canChooseScope(myEmail, { isExpert, isResearcher }) ? (
                <Tabs
                  items={[
                    {
                      key: "mine",
                      label: `${SK.benimListe}${count(mineCount)}`,
                      accessibilityLabel: SK.benimListe.toLocaleLowerCase("tr-TR").replace(/^benim /, "Benim "),
                    },
                    {
                      key: "all",
                      label: `${SK.tumKapsam}${count(patients.length)}`,
                      accessibilityLabel: t("hasta.liste.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk, kayitlarAd: SK.kayitlarAd }),
                    },
                  ]}
                  value={scope}
                  onChange={setScope}
                />
              ) : undefined}
              search={<SearchField label={SK.araEtiketi} placeholder={SK.araYer} value={search} onChangeText={setSearch} />}
              actions={
                <>
                  {listeDolu ? <ToolbarButton label={t("hasta.liste.sec")} icon={<ListChecks />} onPress={secimiAc} disabled={isAdding} /> : null}
                  {kayitYok || altaEkle ? null : <ToolbarButton label={SK.yeniKayit} icon={<Plus />} primary onPress={formuAc} disabled={isAdding} locked={yazmaKilidi} />}
                </>
              }
            />
          )}

          {suzulmus ? sayac : null}
          <View style={s.list} pointerEvents={listTaps.held ? "none" : "auto"} testID="hasta-liste">
            {/* [S4 adım 3] İç dikey ScrollView YOK: kabuk (AppShell) zaten tek kaydırıcı ve keyboardShouldPersistTaps='handled' taşıyor. */}
            {loading ? (
              <Panel flush><ListSkeleton rows={5} label={t("ayarlar.veriTasima.yukleniyor")} testID="hasta-yukleniyor" /></Panel>
            ) : loadError ? (
              <EmptyState
                warn
                icon={<Unplug />}
                // INC-D-63 (Y698): eşleşmemiş / yükleme hatası iletisi profilin dilinde (ev sahibi "hayvanlarınız", araştırma "örnekler").
                title={loadErrorDetail ||
                  (eslesmemis
                    ? evSahibi ? t("hasta.liste.eslesmeGerekliSahip") : arastirmaProfili ? t("hasta.liste.eslesmeGerekliArastirma") : t("hasta.liste.eslesmeGerekli")
                    : evSahibi ? t("hasta.liste.yuklenemediSahip") : arastirmaProfili ? t("hasta.liste.yuklenemediArastirma") : t("hasta.liste.yuklenemedi"))}
                action={<Button label={t("ortak.tekrarDene")} variant="secondary" onPress={loadPatients} />}
              />
            ) : filteredPatients.length === 0 ? (
              <EmptyState
                icon={<PawPrint />}
                title={!myEmail ? kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor) : search ? t("hasta.liste.aramaBos") : SK.bosListe}
                text={kayitYok && !search ? (evSahibi ? t("hasta.liste.bosIpucuSahip") : arastirmaProfili ? t("hasta.liste.bosIpucuArastirma") : t("hasta.liste.bosIpucu")) : undefined}
                action={kayitYok && !altaEkle ? <Button label={SK.yeniKayit} icon={<Plus />} onPress={formuAc} disabled={isAdding} locked={yazmaKilidi} /> : undefined}
              />
            ) : yarilar ? (
              <View style={s.halves} testID="hasta-iki-sutun">
                {yarilar.map((yari, i) => <View key={i} style={s.half}><Panel flush><List>{yari.map(satir)}</List></Panel></View>)}
              </View>
            ) : (
              <Panel flush>
                {groups.map((group, similar) => group.length === 0 ? null : (
                  <Fragment key={similar}>
                    {similar ? <View testID="hasta-benzer"><ListGroupHeader title={t("hasta.liste.benzerYazilis")} /></View> : null}
                    <List>{group.map(satir)}</List>
                  </Fragment>
                ))}
              </Panel>
            )}

            {hiddenCount > 0 && (
              <Button
                label={t("hasta.dahaFazla.metin", { count: hiddenCount })}
                accessibilityLabel={t("hasta.liste.dahaFazlaEtiketi", { count: hiddenCount })}
                variant="secondary"
                onPress={() => setVisibleCount((n) => n + PAGE)}
                block
              />
            )}
            {altaEkle ? <Button label={SK.yeniKayit} icon={<Plus />} onPress={formuAc} locked={yazmaKilidi} block /> : null}
          </View>
          {suzulmus ? null : sayac}
          {/* Güvenlik/KVKK (inceleme): "Tüm Hastaları Sil" paylaşılan hasta-DB'sini yıkar → yalnız VETERİNER (isExpert).
              Araştırma modu (PIN'li de olsa) tüm klinik kayıtlarını silememeli.
              ⚠️ O-B.10 (A-03 · D2.11): arka uç kliniğin tamamını silmeyi YALNIZ cihazın kendisinden kabul eder (telefon, LAN,
              tünel → 403) → düğme de yalnız cihazın kendi ekranında (`isDesktopHost` — loopback) görünür; başka yerde ölü
              eylemdi. Kapı: __tests__/deleteAllVisible.OB10.{lan,tunnel,device}.web.test.tsx
              SHP-12 d: yıkıcı düğme İLK düğme değil — "Seç" kipinde, seçim çubuğundan AYRI, listenin altında (onay penceresi AYNEN).
              UX-079: liste boşken ne o ne "Seç". Sayı bütün kliniğindir ("Tüm Klinik" sekmesiyle aynı), seçimin değil. */}
          {isExpert && isDesktopHost() && secim.secimModu && listeDolu && (
            <DeleteAllRow hint={t("hasta.sil.tumuIpucu")} label={`${t("hasta.sil.tumunuSil")}${count(patients.length)}`} onPress={handleDeleteAll} loading={sayiliyor}
              testID="hasta-hepsini-sil" />
          )}
          {arastirmaProfili && listeDolu ? <Notice icon={<Lightbulb />} text={t("hasta.liste.ornekIpucu")} /> : null}
        </>
      )}
      {!yanda && acikHasta ? hastaSayfasi(acikHasta) : null}
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    list: { gap: d.space.md },
    counter: { color: colors.textSecondary, fontSize: d.type.small },
    halves: { flexDirection: "row", alignItems: "flex-start", gap: d.space.md },
    half: { flex: 1, minWidth: 0 },
    columns: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    column: { width: d.control.row + d.space.sm, gap: 2 },
    wideColumn: { width: d.control.row * 2 + d.space.lg, gap: 2 },
    columnLabel: { color: colors.textTertiary, fontSize: d.type.small },
    columnValue: { color: colors.text, fontSize: d.type.body, fontWeight: "500", fontVariant: ["tabular-nums"] },
  });

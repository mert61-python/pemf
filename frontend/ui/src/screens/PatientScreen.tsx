// Author: mertaygn, cglrgrkn
import { Fragment, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View, TouchableOpacity, ActivityIndicator } from "react-native";
import { PlusCircle, Search, User, CheckCircle, Edit, Trash2, Activity, Check } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { colors, radius, spacing, typography, rs, layoutMax, touch } from "@/theme/tokens";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { duzenlemePayloadu } from "@/utils/hastaGuncelleme";
import { dropHeldForm, registerOpenForm, takeHeldForm, type PatientFormDraft } from "@/utils/heldPatientForm";
import type { Patient, RouteKey } from "@/types/domain";
import { useToast } from "@/components/ui/ToastProvider";
import { useAppNav } from "@/context/AppNavContext";
import { useAcikForm } from "@/ogretici/acikForm";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { useUserMode } from "@/context/UserModeContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { isDesktopHost } from "@/services/desktopSession";
import { backendBuMakinede } from "@/services/backendKonumu";
import { useAuth } from "@/context/AuthContext";
import { canAccess, gecmisSekmeleri } from "@/config/access";
import { HastaSayfasi } from "@/components/domain/HastaSayfasi";
import { gecmisHastaSuzgeciIste } from "@/utils/gecmisHastaSuzgeci";
import { adTekMi } from "@/utils/seansHastasi";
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
import { useCokluSecim } from "@/hooks/useCokluSecim";
import { useTapGuard } from "@/hooks/useTapGuard";
import { hastaninSonAnalizi, hastayaGoreSonAnaliz, kapsamda, sonAnalizOzeti, type AnalizKaydi } from "@/utils/sonAnaliz";
import { SecimCubugu } from "@/components/ui/SecimCubugu";
import { TOPLU_SILME_ONAYI } from "@/services/topluSilme";
import { adVeSahip, secilenHasta } from "@/utils/hastaKimligi";
import { deletionWording } from "@/utils/deletionWording";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { eslesmeDinle, eslesmeGerekliMi } from "@/services/eslesmeDurumu";

/** UX-115: formun bir metin kutusu — `ad` form alanı (backend sütunu), `etiket` kutunun üstündeki kalıcı etiket + erişilebilirlik adı. */
type FormAlanAdi = "name" | "species" | "breed" | "age" | "weight" | "owner" | "vet_contact" | "owner_email";
type FormAlani = { ad: FormAlanAdi; etiket: string; yer: string; klavye?: "numeric" | "phone-pad" | "email-address"; eposta?: boolean };

const BOS_FORM: Record<"id" | FormAlanAdi, string> = {
  id: "", name: "", species: "", breed: "", age: "", weight: "", owner: "", vet_contact: "", owner_email: "",
};

/** UX-025: "Veteriner iletişim telefonu" veteriner profilinde anlamsız (kendisi) → gizli; ev sahibinde KALIR. Gizli alanın kayıtlı değeri
 *  düzenlemede korunur (değişmeyen alan gönderilmez — `duzenlemePayloadu`). */
export function gorunurAlan(ad: FormAlanAdi, p: { veteriner: boolean }): boolean {
  return !(p.veteriner && ad === "vet_contact");
}

/** BG44: kayıt için ad ve tür yeter; öteki kutuların etiketinde "(isteğe bağlı)" yazar. */
const isRequired = (field: FormAlanAdi): boolean => field === "name" || field === "species";

/** UX-115: "İleri" — `i`'den SONRAKİ ilk çizili kutu (çizilmemiş / gizli alan atlanır); yoksa null (son kutu kaydeder). */
export function sonrakiKutu<T>(kutular: (T | null | undefined)[], i: number): T | null {
  for (let j = i + 1; j < kutular.length; j++) {
    const k = kutular[j];
    if (k) return k;
  }
  return null;
}

/** UX-012: kayıtlı tür çip etiketlerinden birine eşitse o çip; değilse (eski serbest metin / "Diğer") "diger"; boşsa seçim yok. */
export function turKipiBul(tur: string, secenekler: { anahtar: string; etiket: string; esler?: string[] }[]): string | null {
  if (!tur.trim()) return null;
  const k = tur.trim().toLocaleLowerCase("tr-TR");
  // INC-E-25 (3) (PUI-4): etiketin İKİ DİLDEKİ eşleri de sayılır — TR'de kaydedilen "Kedi" EN arayüzde "Cat" çipiyle etkin ("Other" değil).
  return secenekler.find((c) => [c.etiket, ...(c.esler ?? [])].some((e) => e.toLocaleLowerCase("tr-TR") === k))?.anahtar ?? "diger";
}

/** UX-012: kartta yaş okunur — kayıt YIL (ondalık); 1 yaşından küçükse ay ("4 ay"), değilse "2,5 yıl"; sayı değilse (eski kayıt) aynen. */
export function yasMetni(yas: string | undefined): string {
  if (!yas) return "-";
  const n = Number(String(yas).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return yas;
  if (n > 0 && n < 1) return i18n.t("hasta.kart.yasAy", { count: Math.max(1, Math.round(n * 12)) });
  const yazim = String(n).replace(".", String(i18n.language).startsWith("tr") ? "," : "."); // TR ondalık virgül
  return i18n.t("hasta.kart.yasYil", { count: n, n: yazim });
}

/** INC-E-25 (2) (E-G5H-2 / PUI-5): düzenleme formu kayıtlı yaşı KARTLA AYNI birimde açar — 1 yıldan küçük ve ay karşılığı BİREBİR geri
 *  dönen değer (`0.33` ↔ 4 ay) "4 + ay"; dönmeyen eski değer (ör. 0.4) ve 1 yaş üstü YIL kalır (kaydetmede sessizce yuvarlanmasın).
 *  Eskiden birim hep "yıl"a sıfırlanıyordu → kart "4 ay" derken form "0.33"; "ay"a basan kullanıcı yaşı ≈ 10 güne indiriyordu. */
export function kayitliYasFormu(yas: string): { deger: string; birim: "yil" | "ay" } {
  const n = Number(String(yas).replace(",", "."));
  if (!yas || !Number.isFinite(n) || n <= 0 || n >= 1) return { deger: yas, birim: "yil" };
  const ay = Math.round(n * 12);
  return ay >= 1 && Math.round((ay / 12) * 100) / 100 === n ? { deger: String(ay), birim: "ay" } : { deger: yas, birim: "yil" };
}

/** SHP-13 f: kart başlığında adın (simge dahil) en az genişliği — üç eylem simgesiyle birlikte sığmazsa eylemler alt satıra iner. */
export const AD_TABANI = 150;
/** SHP-12 d: "Kedi · Tekir"; boş alan yazılmaz (eskiden tür / ırk boşken tek başına "·"). */
export const turIrk = (p: Pick<Patient, "species" | "breed">): string => [p.species, p.breed].filter((v) => !!v && !!String(v).trim()).join(" · ");


export function PatientScreen() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const {
    navigateTo, setSelectedPatient, silinenHastayiBirak, refreshSelectedPatient, selectionMark, yeniKayitIste, yeniKayitIstegiOku, yeniKayitDonusu,
  } = useAppNav();
  // INC-D-65 (Y701): SİLİNEN hayvan seçili kalmaz — kalsaydı sonraki analiz / seans silinmiş kimliğe yazılırdı. Karar silme BİTTİĞİNDEKİ
  // seçime bakar (istek sürerken başka hasta seçildiyse o kalır); anahtar listeninkiyle aynı (kimlik, kimliksiz eski kayıtta ad).
  // INC-A-71 (4): seçim bağlamda düşer — istek sürerken tanıtım açıldıysa bu ekran çoktan sökülmüştür, gerçek seçim yine düşmeli.
  const silinenSeciliyseBirak = (silinenler: readonly string[] | "hepsi") => silinenHastayiBirak?.(silinenler);
  const { userMode, isExpert, isResearcher } = useUserMode();
  // SG.G1 / G2: kapsam düğmelerinin dili profile göre (araştırmada "Tüm Ekip" / "Benim Örneklerim"; veteriner metinleri AYNEN).
  const evSahibi = userMode === "pet_owner";
  const arastirmaProfili = !!isResearcher || userMode === "researcher";
  // UX-058: ev sahibinde ekran dili "Hayvanlarım" — profil sözlüğünün sahip dalı klinik EKRAN metinlerini paylaşıyordu ("Yeni Hasta Kayıt",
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
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("operatörünüzü seçin" DEMEZ).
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
  useEffect(() => {
    const route = yeniKayitDonusu?.();
    if (route) returnTo.current = { key: formKey.current, route };
    yeniKayitIste?.(false);
    return () => { formKey.current = {}; };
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
  const [yasBirimi, setYasBirimi] = useState<"yil" | "ay">("yil");

  const [form, setForm] = useState(BOS_FORM);
  // ⚠️ LOST-UPDATE SAVUNMASI (denetim 2026-08-30): düzenlemeye başlarkenki ORİJİNAL değerler.
  // Kaydederken yalnız DEĞİŞEN alanlar gönderilir → backend field-merge dokunulmayan alanı korur.
  // İki cihaz aynı hastayı farklı alanlarda düzenlerse biri diğerini SİLMEZ. Tüm-form göndermek
  // (eski davranış) B'nin bayat değerini A'nın yeni değerinin üstüne yazıyordu.
  const [editBaseline, setEditBaseline] = useState<Record<string, string>>({});
  // UX-115: formun metin kutuları sırayla ("İleri" zinciri) — `formAlanlari` sırasıyla aynı dizin.
  const girdiler = useRef<(TextInput | null)[]>([]);
  // UX-040 (önerilen (b) — YENİ SÜTUN / GÖÇ YOK): araştırma ÖRNEK formu mevcut sütunlara eşlenir — Örnek adı → name · Örnek türü →
  // species · Hücre hattı / fantom kodu → breed · Grup [Deney / Kontrol] → owner · Not → vet_contact. Yaş / kilo / e-posta YOK (petri
  // kartındaki "Kilo: - kg"); kayıt tarihi sunucunun (created_at), formda girilmez.
  const tumAlanlar: FormAlani[] = arastirmaProfili ? [
    { ad: "name", etiket: t("hasta.form.ornekAdEtiketi"), yer: t("hasta.form.ornekAdYer") },
    { ad: "species", etiket: t("hasta.form.ornekTurEtiketi"), yer: t("hasta.form.ornekTurYer") },
    { ad: "breed", etiket: t("hasta.form.hucreHattiEtiketi"), yer: t("hasta.form.hucreHattiYer") },
    { ad: "owner", etiket: t("hasta.form.grupEtiketi"), yer: t("hasta.form.grupYer") },
    { ad: "vet_contact", etiket: t("hasta.form.notEtiketi"), yer: t("hasta.form.notYer") },
  ] : [
    // INC-E-24: ev sahibinde kalıcı ad etiketi (UX-115 ile hep ekranda) "Hayvan adı".
    { ad: "name", etiket: evSahibi ? t("hasta.form.sahip.adEtiketi") : t("hasta.form.adEtiketi"),
      yer: evSahibi ? t("hasta.form.sahip.adYer") : t("hasta.form.adYer") },
    { ad: "species", etiket: t("hasta.form.turEtiketi"), yer: t("hasta.form.turYer") },
    { ad: "breed", etiket: t("hasta.form.irkEtiketi"), yer: t("hasta.form.irkYer") },
    { ad: "age", etiket: t("hasta.form.yasEtiketi"), yer: t("hasta.form.yasYer"), klavye: "numeric" },
    { ad: "weight", etiket: t("hasta.form.kiloEtiketi"), yer: t("hasta.form.kiloEtiketi"), klavye: "numeric" },
    { ad: "owner", etiket: t("hasta.form.sahipEtiketi"), yer: t("hasta.form.sahipYer") },
    { ad: "vet_contact", etiket: t("hasta.form.vetTelEtiketi"), yer: t("hasta.form.vetTelYer"), klavye: "phone-pad" },
    { ad: "owner_email", etiket: t("hasta.form.sahipEpostaEtiketi"), yer: t("hasta.form.sahipEpostaYer"), klavye: "email-address", eposta: true },
  ];
  const formAlanlari = tumAlanlar.filter((a) => gorunurAlan(a.ad, { veteriner: isExpert && !arastirmaProfili }));
  // INC-E-24 (Y647): formun başlığı · zorunlu alan hatası · kayıt bildirimi profile göre — klinik metni ("Yeni Hasta Ekle", "Hasta Adı")
  // araştırmaya ("Örnek") ve ev sahibine ("Hayvan") sızmaz. Veteriner metinleri AYNEN. Tam anahtarlar (şablon dizgisi yok — tsc / i18n defteri).
  const FM = arastirmaProfili
    ? { ekle: t("hasta.form.arastirma.ekleBaslik"), duzenle: t("hasta.form.arastirma.duzenleBaslik"), doldurun: t("hasta.form.arastirma.doldurun"),
        kaydedildi: t("hasta.form.arastirma.kaydedildi"), guncellendi: t("hasta.form.arastirma.guncellendi") }
    : evSahibi
      ? { ekle: t("hasta.form.sahip.ekleBaslik"), duzenle: t("hasta.form.sahip.duzenleBaslik"), doldurun: t("hasta.form.sahip.doldurun"),
          kaydedildi: t("hasta.form.sahip.kaydedildi"), guncellendi: t("hasta.form.sahip.guncellendi") }
      : { ekle: t("hasta.form.ekleBaslik"), duzenle: t("hasta.form.duzenleBaslik"), doldurun: t("hasta.form.doldurun"),
          kaydedildi: t("hasta.form.kaydedildi"), guncellendi: t("hasta.form.guncellendi") };
  // "İleri": sonraki ÇİZİLİ kutu (`sonrakiKutu`).
  const sonrakiKutuyaGec = (i: number) => sonrakiKutu(girdiler.current.slice(0, formAlanlari.length), i)?.focus();
  const turSecenekleri = arastirmaProfili
    ? [
        { anahtar: "fantom", etiket: t("hasta.form.turFantom"), esler: [t("hasta.form.turFantom", { lng: "tr" }), t("hasta.form.turFantom", { lng: "en" })] },
        { anahtar: "petri", etiket: t("hasta.form.turPetri"), esler: [t("hasta.form.turPetri", { lng: "tr" }), t("hasta.form.turPetri", { lng: "en" })] },
        { anahtar: "doku", etiket: t("hasta.form.turDoku"), esler: [t("hasta.form.turDoku", { lng: "tr" }), t("hasta.form.turDoku", { lng: "en" })] },
      ]
    : [
        { anahtar: "kedi", etiket: t("hasta.form.turKedi"), esler: [t("hasta.form.turKedi", { lng: "tr" }), t("hasta.form.turKedi", { lng: "en" })] },
        { anahtar: "kopek", etiket: t("hasta.form.turKopek"), esler: [t("hasta.form.turKopek", { lng: "tr" }), t("hasta.form.turKopek", { lng: "en" })] },
      ];
  // UX-040: araştırmada Grup için hızlı seçim (kutu yine yazılabilir — başka grup adı).
  const grupSecenekleri = arastirmaProfili
    ? [
        { anahtar: "deney", etiket: t("hasta.form.grupDeney"), esler: [t("hasta.form.grupDeney", { lng: "tr" }), t("hasta.form.grupDeney", { lng: "en" })] },
        { anahtar: "kontrol", etiket: t("hasta.form.grupKontrol"), esler: [t("hasta.form.grupKontrol", { lng: "tr" }), t("hasta.form.grupKontrol", { lng: "en" })] },
      ]
    : [];
  const turKipi = turKipiBul(form.species, turSecenekleri);
  // INC-E-25 (3) / (9): grup çipi de tür çipiyle AYNI kural (harf duyarsız, iki dil).
  const grupKipi = turKipiBul(form.owner, grupSecenekleri);
  // INC-E-25 (3) (PUI-3): "Diğer" basıldığı anda seçili görünür — tür boşken etkin çip metinden türetilemez, seçim ayrı tutulur.
  const [digerSecili, setDigerSecili] = useState(false);
  const digerEtkin = turKipi === "diger" || (turKipi === null && digerSecili);

  /** Formu kapat ve boşalt (kayıt sonrası · İptal · kilit). */
  const formuKapat = () => {
    formKey.current = {};
    setIsAdding(false);
    setEditingId(null);
    setForm(BOS_FORM);
    setYasBirimi("yil");
    setDigerSecili(false);
  };
  // DA-35 (K-d51): kilitte ya da operatör değişince form KAPANIR — hasta / sahip bilgisi kilitli ekranda, başka hekimin önünde kalmaz.
  // Yazılanlar kaybolmaz: AYNI kişi dönünce form bıraktığı gibi açılır. Kimlik ekrandan geç gelirse ("" → hekim) form yerinde kalır.
  const formKimligi = useRef(myEmail);
  const openForm = (): PatientFormDraft | null => (isAdding
    ? { identity: myEmail, key: formKey.current, editingId, form, baseline: editBaseline, ageUnit: yasBirimi, otherSpecies: digerSecili } : null);
  const openDraft = (d: PatientFormDraft) => {
    formKey.current = d.key;
    setEditingId(d.editingId);
    setForm({ ...BOS_FORM, ...d.form });
    setEditBaseline(d.baseline);
    setYasBirimi(d.ageUnit);
    setDigerSecili(d.otherSpecies);
    setIsAdding(true);
  };
  // BG81: oturum istem dışı biterse o ANKİ form okunur (tanıtımın örnek formu değil).
  useEffect(() => registerOpenForm(() => {
    const draft = tanitimDeposu.durum().acik ? null : openForm() ?? lockDraft.current;
    return draft && { profile: userMode, draft };
  }));
  useEffect(() => {
    // Oturum bitince yarım kalan form: yazanın kimliği gelince açılır (operatörlü cihazda PIN'den sonra; aşağıdaki kimlik etkisi).
    const back = takeHeldForm(session?.email, userMode);
    if (back?.identity === myEmail) openDraft(back);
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

  const loadPatients = async () => {
    setLoading(true);
    setLoadError(false);
    let sunucuGerekcesi = "";
    const res = await apiGet<{ status: string, data: Patient[] }>("/patients", { status: "error", data: [] }, {
      onHttpError: (durum, detay) => { if (durum === 503 && detay) sunucuGerekcesi = detay; },
    });
    // ŞEKİL DOĞRULAMASI: `data` dizi gelmezse aşağıdaki `.filter`/`.map` çöker.
    if (res.status === "success" && Array.isArray(res.data)) {
      setPatients(res.data);
    } else {
      setLoadErrorDetail(sunucuGerekcesi);
      setLoadError(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadPatients();
  }, []);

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
    if (!form.name || !form.species) {
      showToast(FM.doldurun, "error");
      return;
    }

    // Validasyon — TR ondalık virgülünü kabul et (3,5 → 3.5).
    const ageN = Number(String(form.age).replace(",", "."));
    // UX-012: "ay" seçiliyse yıla çevrilir (4 ay → 0.33); üst sınır yıl cinsinden 50. Yaş doz / seans hesabına GİRMEZ (kayıt + rapor).
    const yasYil = yasBirimi === "ay" ? Math.round((ageN / 12) * 100) / 100 : ageN;
    const weightN = Number(String(form.weight).replace(",", "."));
    // INC-E-25 (4) (E-G5H-R1): denetim yalnız formda ÇİZİLEN alanlar için — araştırma ÖRNEK formu yaş / kilo / e-posta göstermez; kayıtlı
    // değeri geçersiz eski örnek ("2 yaş") ekranda olmayan bir kutu yüzünden hiç düzenlenemiyordu (değişmeyen gizli alan zaten gönderilmez).
    const cizili = new Set<string>(formAlanlari.map((a) => a.ad));
    if (cizili.has("age") && form.age && (isNaN(ageN) || ageN < 0 || yasYil > 50)) {
      showToast(t("hasta.form.yasAraligi"), "error");
      return;
    }
    // BG19: 0 kg kayıt kartta ve belirti formunda "kilo girilmiş" sayılıyordu.
    if (cizili.has("weight") && form.weight && (isNaN(weightN) || weightN <= 0 || weightN > 200)) {
      showToast(t("hasta.form.kiloAraligi"), "error");
      return;
    }
    // E-posta opsiyonel; girildiyse basit format kontrolü (rapor gönderimi için).
    if (cizili.has("owner_email") && form.owner_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.owner_email.trim())) {
      showToast(t("hasta.form.gecersizEposta"), "error");
      return;
    }

    // ⚠️ A-61 (D2.70): hasta eklemek KİMLİK ister. Kayıtlı operatörlü cihazda kimse seçili değilken istek GÖNDERİLMEZ:
    // kimliksiz eklenen hasta sahipsiz yazılır ve kliniğin HER hekiminin "Benim" listesine düşerdi. Operatörsüz tek
    // hekimli klinikte kimlik oturum e-postasıdır (Kural 2 — engel yok).
    if (!editingId && !myEmail) {
      showToast(kimlikIstemi(eklemeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error");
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
    const res = await apiPost<{ status: string; patient_id?: string }>("/patients", payload, { status: "error" },
      { gerekceyiCagiranGosterir: true, onHttpError: (_status, detail) => { reason = detail || ""; } });
    setSaving(false);

    if (res.status === "success") {
      // UX-110 (PatientScreen kolu): ev sahibi YENİ hayvan ekleyince o hayvan SEÇİLİ olur — Teşhis'e dönünce "hayvanınızı seçin" demez
      // (+2 dokunuş). Düzenleme ve klinik / araştırma profili seçimi DEĞİŞTİRMEZ (hekim seçimi "Seans başlat"la yapar).
      // H4-2.2: yanıt beklenirken başka hayvan seçildiyse ya da kişi değiştiyse o seçim ezilmez.
      if (evSahibi && !editingId && res.patient_id && selectionMark?.() === markBefore) {
        // INC-D-73 (1): seçimi kullanıcı yapmadı → kendiliğinden (INC-A-56): yalnız ev sahibi profilinde geçerli, Veteriner'e / Araştırma'ya geçmez.
        setSelectedPatient({ ...secilenHasta({ ...normalized, id: res.patient_id }), kendiliginden: "pet_owner" });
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
    } else {
      showToast(reason || t("hasta.form.islemHatasi"), "error"); // BG88: sunucunun gerekçesi ("diskte yer kalmadı …")
    }
  };

  const handleEdit = (p: Patient) => {
    const loaded = {
      id: p.id || "",
      name: p.name || "",
      species: p.species || "",
      breed: p.breed || "",
      age: p.age || "",
      weight: p.weight || "",
      owner: p.owner || "",
      vet_contact: p.vet_contact || "",
      owner_email: p.owner_email || ""
    };
    // INC-E-25 (2): yaş kartla aynı birimde (baseline HAM kayıt kalır — kaydetmede yıl karşılığı karşılaştırılır, değişmeyen yaş gitmez).
    const yasFormu = kayitliYasFormu(loaded.age);
    formKey.current = {};
    setForm({ ...loaded, age: yasFormu.deger });
    setEditBaseline(loaded);  // orijinal snapshot → kaydetmede diff için
    setYasBirimi(yasFormu.birim);
    setDigerSecili(false);
    setEditingId(p.id ?? null);
    setIsAdding(true);
  };

  const handleDelete = async (id: string) => {
    // ⚠️ D2.72 (B-6.26 · Y92): tekil silme de YALNIZ kendi kaydına (kural `patientScope.silinebilir`, backend aynısını
    // jetondan uygular). Eskiden her görünen kartta "sil" başka hekimin kaydına istek gönderiyordu.
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    const hedef = patients.find((p) => p.id === id);
    if (!hedef || !silinebilir(hedef, silmeBaglami)) { showToast(baskaHekimSilmeMetni(!arastirmaProfili), "error"); return; }
    // platformConfirm = web-güvenli onay. (Alert.alert çoklu-buton WEB'de tetiklenmez → "Sil" onPress
    // hiç çalışmıyor, istek gitmiyordu → "hasta silme çalışmıyor". window.confirm'e düşer.)
    if (!(await platformConfirm(deletion.title, deletion.question(adVeSahip(hedef.name, hedef.owner, userMode)), t("ortak.sil"), { tehlikeli: true }))) return;
    // Sunucu: POST /api/patients/{id}/delete (Expo-uyumlu) veya DELETE /api/patients/{id}.
    // ⚠️ Y108 (S-B.5): olmayan hasta 404 → "zaten silinmiş" (bilgi) + liste yenilenir (seans kartıyla aynı — D2.43); diğer
    // hatalarda sunucunun gerekçesi (428 kimlik, 403 başka hekim, 500 arıza). Kapı: __tests__/hastaTekilSilme.Y108.web.test.tsx
    const hata = { durum: 0, detay: "" };
    const res = await apiPost<{ status: string }>(`/patients/${id}/delete`, {}, { status: "error" },
      { silent: true, onHttpError: (durum, detay) => { hata.durum = durum; hata.detay = detay || ""; } });
    if (res.status === "success" || res.status === undefined) {
      showToast(deletion.done, "success");
      silinenSeciliyseBirak([id]);
      loadPatients();
    } else if (hata.durum === 404) {
      showToast(deletion.alreadyDeleted, "info"); // Y108: sunucu 404 (başka cihazda / sekmede silinmiş) → bilgi; liste yenilenir
      silinenSeciliyseBirak([id]);
      loadPatients();
    } else {
      showToast(hata.detay || deletion.failed, "error");
    }
  };

  const handleDeleteAll = async () => {
    // ⚠️ Y106 (S-B.3): kayıtlı operatörlü klinikte kliniğin TAMAMINI silmek SEÇİLİ operatör ister (backend 428 der; iz onun
    // adına). Kimliksizken (kimse seçili değil / kilit sonrası) istek GÖNDERİLMEZ, onay penceresi bile açılmaz. Operatörsüz
    // klinikte `myEmail` oturum e-postasıdır (Kural 2). Kapı: __tests__/tumunuSil.Y106.web.test.tsx
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    if (!(await platformConfirm(t("hasta.sil.tumuBaslik"), t("hasta.sil.tumuGovde"), t("hasta.sil.hepsiniSil"), { tehlikeli: true }))) return;
    // Backend (audit B-8.2) kazara toplu-silmeye karşı confirm ister.
    const res = await apiPost<{ status: string; vacuum_ok?: boolean }>(`/patients/delete_all`, { confirm: "DELETE_ALL" }, { status: "error" });
    if (res.status === "success") {
      showToast(t("hasta.sil.tumuSilindi"), "success");
      silinenSeciliyseBirak("hepsi");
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

  // UX-024 (Y562): karta dokununca HASTA SAYFASI (bilgi · son seanslar · son yapay zekâ sonucu · yazılı eylemler). null → kapalı.
  const [acikHasta, setAcikHasta] = useState<Patient | null>(null);
  // INC-D-69 (2) (Y103): kimlik düşünce (otomatik kilit) ya da operatör değişince açık sayfa KAPANIR — hasta / sahip adı kilitli ekranda kalmaz,
  // "Seans başlat" kimliksiz seçim kurmaz; aynı kişi geri gelince de kendiliğinden açılmaz.
  useEffect(() => { setAcikHasta(null); }, [myEmail]);
  // Ev sahibine seans / cihaz kaydı SIZMAZ: seans bölümü yalnız Geçmiş'te seanslar sekmesi olan profilde (`gecmisSekmeleri`, tek kaynak).
  const seanslarGorunur = gecmisSekmeleri(userMode).includes("seanslar");
  /** Kartın AYNI kuralıyla dolu bilgi satırları (araştırmada Grup / Not; klinikte Sahip (ev sahibinde yok) · Kilo · Yaş). */
  const hastaBilgileri = (p: Patient): string[] =>
    arastirmaProfili
      ? [p.owner ? t("hasta.kart.grup", { grup: p.owner }) : "", p.vet_contact ? t("hasta.kart.not", { not: p.vet_contact }) : ""].filter(Boolean)
      : [
          evSahibi ? "" : `${t("hasta.kart.sahip")}${p.owner || t("hasta.kart.belirtilmemis")}`,
          p.weight ? t("hasta.kart.kilo", { kilo: p.weight }) : "",
          p.age ? t("hasta.kart.yas", { yas: yasMetni(p.age) }) : "",
        ].filter(Boolean);

  /** UX-024: hasta sayfası YALNIZ açıkken çizilir (kapanınca sökülür) — eylemler açık hastayla, kuralları aşağıdaki işlevlerde AYNEN. */
  const hastaSayfasi = (h: Patient) => {
    const ozet = sonAnalizOzeti(hastaninSonAnalizi(sonAnalizler, h));
    const esleme = { id: h.id, ad: h.name, adTek: adTekMi(patients, h.name), kayitliKimlikler: patients.map((p) => p.id) };
    return (
      <HastaSayfasi
        {...esleme}
        altBaslik={turIrk(h)}
        bilgiler={hastaBilgileri(h)}
        sonAnaliz={ozet ? t("hasta.kart.sonAnaliz", { ozet }) : null}
        kapsam={{ scope: etkinScope, myEmail }}
        onSeansBaslat={canAccess(userMode, "control") ? () => { setAcikHasta(null); handleStartSession(h); } : undefined}
        onTumSeanslar={seanslarGorunur ? () => {
          gecmisHastaSuzgeciIste({ ...esleme, kapsam: etkinScope === "all" ? "all" : "mine" });
          setAcikHasta(null);
          navigateTo("gecmis");
        } : undefined}
        onDuzenle={() => { setAcikHasta(null); handleEdit(h); }}
        onSil={() => { setAcikHasta(null); void handleDelete(h.id!); }}
        onClose={() => setAcikHasta(null)}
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
  // ⚠️ "Tümünü Sil" İLE AYNI ŞEY DEĞİL: bu, operatörün SEÇTİKLERİNİ siler ve o yüzden
  // veteriner-kısıtına (isExpert) tabi değildir — kendi kayıtlarını seçip silmek olağan iştir.
  // ⚠️ Seçim yalnız EKRANDA GÖRÜNEN kayıtlara kapanır (bkz. useCokluSecim "hayalet seçim"):
  // kapsam/arama değişince operatörün artık göremediği kayıtlar silinmez.
  const secim = useCokluSecim<string>(filteredPatients.map((p) => p.id || p.name || ""));
  // UX-079: boş listede (yüklendi, hata yok, HİÇ kayıt yok) "Seç" / "Tümünü Sil" ölü düğmedir → gizli; ileti + tek düğme ("Yeni … Kayıt").
  // ⚠️ Süzülmemiş toplam (`visibleTotal`) — kimliksizken / aramada liste boş GÖRÜNÜR ama kayıt vardır (Y106 akışı sürer).
  const listeDolu = !loading && !loadError && visibleTotal > 0;
  // INC-E-25 (1) (E-G5H-1 / PUI-2): liste BOŞALINCA (tümü silindi) Seç kipi kapanır — yoksa ilk yeni kayıtta ekran kendiliğinden seçim
  // kipinde, başlıkta "Tümünü Sil" ile açılıyordu (SHP-12 d: yıkıcı düğme yalnız bilerek açılan kipte). (`loadPatients` yeniden yüklemede
  // listeyi boşaltmaz, hatada eskisini tutar → boş liste = gerçekten kayıt yok.)
  const listeBos = visibleTotal === 0;
  const { secimModu, secimModunuDegistir } = secim;
  useEffect(() => {
    if (listeBos && secimModu) secimModunuDegistir();
  }, [listeBos, secimModu, secimModunuDegistir]);
  const [siliniyor, setSiliniyor] = useState(false);

  const secilenleriSil = async () => {
    const secilenler = secim.seciliKimlikler.filter(Boolean);
    if (secilenler.length === 0 || siliniyor) return;
    // ⚠️ D2.72 (B-6.26 · Y92): istek YALNIZ silinebilen (kendi) kayıtlarla gider; dışarıda kalanların SAYISI onayda
    // söylenir. Eskiden "Tüm Klinik → Tümünü Seç" başka hekimlerin hastalarını isteğe koyuyordu (araştırma profili
    // "Tümünü Sil" kısıtını böyle dolanıyordu). Backend aynı kuralı jetondan uygular (karışık seçim → 403, hiçbiri).
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    const kimlikler = secilenler.filter((k) => {
      const p = patients.find((x) => (x.id || x.name || "") === k);
      return !!p && silinebilir(p, silmeBaglami);
    });
    if (kimlikler.length === 0) { showToast(baskaHekimSilmeMetni(!arastirmaProfili), "error"); return; }
    const ok = await platformConfirm(
      deletion.selectedTitle,
      deletion.selectedQuestion(kimlikler.length, silinmeyecekNotu(secilenler.length - kimlikler.length, cihazDisi, !arastirmaProfili)),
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
      silinenSeciliyseBirak(kimlikler);
      secim.temizle();
      loadPatients();
    } else {
      showToast(t("hasta.sil.topluBasarisizKisa"), "error");
    }
  };

  return (
    <View style={styles.container}>
      {/* SHP-12 d: sayfa başlığını kabuğun üst çubuğu yazar ("Hasta Kayıtları") — ekranın kendi "Hasta Veritabanı" başlığı İKİNCİ başlıktı,
          kaldırıldı. SHP-13 b: düğme satırı SARAR (telefon 360'ta "Yeni Hasta Kayıt" ekran dışına taşıyordu). */}
      <View style={styles.header}>
        <View style={styles.headerButonlari}>
          {/* Güvenlik/KVKK (inceleme): "Tümünü Sil" paylaşılan hasta-DB'sini yıkar → yalnız VETERİNER (isExpert).
              Araştırma modu (PIN'li de olsa) tüm klinik kayıtlarını silememeli.
              ⚠️ O-B.10 (A-03 · D2.11): arka uç kliniğin tamamını silmeyi YALNIZ cihazın kendisinden kabul eder (telefon, LAN,
              tünel → 403) → düğme de yalnız cihazın kendi ekranında (`isDesktopHost` — loopback) görünür; başka yerde ölü
              eylemdi. Kapı: __tests__/tumunuSilGorunurluk.OB10.{lan,tunel,cihaz}.web.test.tsx
              SHP-12 d: yıkıcı düğme İLK düğme değil — "Seç" kipinin İÇİNDE (onay penceresi AYNEN). UX-079: liste boşken ne o ne "Seç". */}
          {isExpert && isDesktopHost() && secim.secimModu && listeDolu && (
            <Button
              label={t("hasta.sil.tumunuSil")}
              icon={<Trash2 color={colors.danger} size={16} />}
              variant="secondary"
              onPress={handleDeleteAll}
            />
          )}
          {listeDolu ? (
            <Button
              label={secim.secimModu ? t("hasta.liste.secimiKapat") : t("hasta.liste.sec")}
              icon={!secim.secimModu ? <CheckCircle color={colors.primary} size={16} /> : undefined}
              variant="secondary"
              onPress={secim.secimModunuDegistir}
            />
          ) : null}
          <Button
            label={isAdding ? t("ayarlar.iptal") : SK.yeniKayit}
            icon={!isAdding ? <PlusCircle color={colors.white} size={16} /> : undefined}
            variant={isAdding ? "secondary" : "primary"}
            onPress={isAdding ? formuKapat : () => setIsAdding(true)}
          />
        </View>
      </View>

      {isAdding && (
        <Card style={styles.formCard}>
          <Text style={styles.formTitle}>{editingId ? FM.duzenle : FM.ekle}</Text>
          {/* UX-115: kutunun ÜSTÜNDE kalıcı etiket (yer tutucu yazmaya başlayınca kayboluyordu); klavyede "İleri" sonraki kutuya geçer,
              sonuncuda "Bitti" kaydeder. Alan tablosu `formAlanlari` (profile göre — UX-025 / UX-040 aynı tabloda). */}
          <ResponsiveGrid minItemWidth={200}>
            {formAlanlari.map((a, i) => {
              const son = i === formAlanlari.length - 1;
              const kutu = (
                <TextInput
                  ref={(r) => { girdiler.current[i] = r; }}
                  style={styles.input}
                  accessibilityLabel={a.etiket}
                  accessibilityHint={isRequired(a.ad) ? undefined : t("hasta.form.istegeBagli")}
                  placeholder={a.yer}
                  placeholderTextColor={colors.textMuted}
                  value={form[a.ad]}
                  onChangeText={(v) => setForm((f) => ({ ...f, [a.ad]: v }))}
                  keyboardType={a.klavye ?? "default"}
                  autoCapitalize={a.eposta ? "none" : undefined}
                  autoCorrect={a.eposta ? false : undefined}
                  returnKeyType={son ? "done" : "next"}
                  submitBehavior={son ? "blurAndSubmit" : "submit"}
                  onSubmitEditing={() => (son ? handleAddOrEditPatient() : sonrakiKutuyaGec(i))}
                />
              );
              return (
                <View key={a.ad} style={styles.alan}>
                  <Text style={styles.alanEtiketi}>
                    {a.etiket}
                    {isRequired(a.ad) ? null : <Text style={styles.optional}>{` (${t("hasta.form.istegeBagli")})`}</Text>}
                  </Text>
                  {/* UX-012: tür için hızlı seçim çipi (Kedi · Köpek · Diğer); kutu HEP yerinde (erişilebilirlik adı + eski serbest metin kayıtları),
                      "Diğer" kutuyu boşaltıp odaklar. Etkin çip yazılı türden türetilir. */}
                  {a.ad === "species" ? (
                    <View style={styles.cipSatiri}>
                      {turSecenekleri.map((c) => (
                        <Chip
                          key={c.anahtar}
                          label={c.etiket}
                          active={turKipi === c.anahtar}
                          onPress={() => { setDigerSecili(false); setForm((f) => ({ ...f, species: c.etiket })); }}
                          testID={`hasta-tur-${c.anahtar}`}
                        />
                      ))}
                      <Chip
                        label={t("hasta.form.turDiger")}
                        active={digerEtkin}
                        onPress={() => {
                          // INC-E-25 (3) (E-G5H-5): bilinen tür (harf / dil duyarsız — etkin çiple AYNI kural) boşaltılır; serbest metin kalır.
                          setDigerSecili(true);
                          setForm((f) => { const k = turKipiBul(f.species, turSecenekleri); return k && k !== "diger" ? { ...f, species: "" } : f; });
                          girdiler.current[i]?.focus(); // "Diğer": tür kutusuna yaz
                        }}
                        testID="hasta-tur-diger"
                      />
                    </View>
                  ) : null}
                  {a.ad === "owner" && grupSecenekleri.length ? (
                    <View style={styles.cipSatiri}>
                      {grupSecenekleri.map((c) => (
                        <Chip
                          key={c.anahtar}
                          label={c.etiket}
                          active={grupKipi === c.anahtar}
                          onPress={() => setForm((f) => ({ ...f, owner: c.etiket }))}
                          testID={`hasta-grup-${c.anahtar}`}
                        />
                      ))}
                    </View>
                  ) : null}
                  {/* UX-012: yaş sayı + [yıl | ay] — 4 aylık yavru girilebilir; kayıt HER ZAMAN yıl (ondalık). */}
                  {a.ad === "age" ? (
                    <View style={styles.yasSatiri}>
                      <View style={styles.yasKutusu}>{kutu}</View>
                      {(["yil", "ay"] as const).map((b) => (
                        <Chip
                          key={b}
                          label={b === "yil" ? t("hasta.form.yasBirimYil") : t("hasta.form.yasBirimAy")}
                          active={yasBirimi === b}
                          onPress={() => setYasBirimi(b)}
                          testID={`hasta-yas-birimi-${b}`}
                        />
                      ))}
                    </View>
                  ) : kutu}
                </View>
              );
            })}
          </ResponsiveGrid>
          <View style={styles.saveBtn}>
            <Button label={saving ? t("hesap.operator.kaydediliyor") : editingId ? t("guncelleme.guncelle") : t("ayarlar.kaydet")} icon={<CheckCircle color={colors.white} size={16} />} onPress={handleAddOrEditPatient} disabled={saving} />
          </View>
        </Card>
      )}

      {/* Klinik-içi görünüm: hekim varsayılan kendi hastalarını görür, isterse tüm kliniğe geçer.
          ⚠️ KVKK 2026-08-08: "Tüm Klinik" EV SAHİBİNE KAPALI. Bu ekran pet_owner'a yeni açıldı
          (AI hasta seçimi için); hasta DB'si aynı makinede profiller arasında PAYLAŞILDIĞINDAN
          ev sahibi sekmeye basıp kliniğin tüm hasta listesini (sahip adı/iletişim = kişisel veri)
          görebilirdi. Ev sahibi YALNIZ kendi kayıtlarını görür — `scope` "mine"da kilitli. */}
      {canChooseScope(myEmail, { isExpert, isResearcher }) ? (
        <View style={styles.segment}>
          <TouchableOpacity
            style={[styles.segmentBtn, scope === "mine" && styles.segmentBtnActive]}
            onPress={() => setScope("mine")}
            accessibilityLabel={SK.benimListe.toLocaleLowerCase("tr-TR").replace(/^benim /, "Benim ")}
          >
            <Text style={[styles.segmentText, scope === "mine" && styles.segmentTextActive]} numberOfLines={1}>
              {SK.benimListe}{mineCount ? ` (${mineCount})` : ""}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, scope === "all" && styles.segmentBtnActive]}
            onPress={() => setScope("all")}
            accessibilityLabel={t("hasta.liste.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk, kayitlarAd: SK.kayitlarAd })}
          >
            <Text style={[styles.segmentText, scope === "all" && styles.segmentTextActive]} numberOfLines={1}>
              {SK.tumKapsam} ({patients.length})
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.searchBox}>
        <Search color={colors.textMuted} size={20} />
        <TextInput
          style={styles.searchInput}
          accessibilityLabel={SK.araEtiketi}
          placeholder={SK.araYer}
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      <View style={styles.list} pointerEvents={listTaps.held ? "none" : "auto"} testID="hasta-liste">
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
        {!loading && !loadError && sayacMetni ? (
          <Text style={styles.sayac} testID="hasta-sayac">{sayacMetni}</Text>
        ) : null}
        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.emptyText}>{t("ayarlar.veriTasima.yukleniyor")}</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateBox}>
            <Text style={styles.emptyText}>
              {/* INC-D-63 (Y698): eşleşmemiş / yükleme hatası iletisi profilin dilinde (ev sahibi "hayvanlarınız", araştırma "örnekler"). */}
              {loadErrorDetail ||
                (eslesmemis
                  ? evSahibi ? t("hasta.liste.eslesmeGerekliSahip") : arastirmaProfili ? t("hasta.liste.eslesmeGerekliArastirma") : t("hasta.liste.eslesmeGerekli")
                  : evSahibi ? t("hasta.liste.yuklenemediSahip") : arastirmaProfili ? t("hasta.liste.yuklenemediArastirma") : t("hasta.liste.yuklenemedi"))}
            </Text>
            <Button label={t("ortak.tekrarDene")} variant="secondary" onPress={loadPatients} />
          </View>
        ) : filteredPatients.length === 0 ? (
          <Text style={styles.emptyText}>
            {!myEmail ? kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor) : search ? t("hasta.liste.aramaBos") : SK.bosListe}
          </Text>
        ) : (
          <>
          {secim.secimModu ? (
            <SecimCubugu
              seciliSayi={secim.seciliSayi}
              hepsiSecili={secim.hepsiSecili}
              onTumunuSec={secim.tumunuSec}
              onTemizle={secim.temizle}
              onSil={secilenleriSil}
              onVazgec={secim.secimModunuDegistir}
              siliniyor={siliniyor}
              gizliSayi={hiddenCount}
              silEtiketi={deletion.selectedTitle}
              testID="hasta-secim-cubugu"
            />
          ) : null}
          {groups.map((group, similar) => group.length === 0 ? null : (
          <Fragment key={similar}>
          {similar ? (
            <Text style={styles.sayac} accessibilityRole="header" testID="hasta-benzer">{t("hasta.liste.benzerYazilis")}</Text>
          ) : null}
          <ResponsiveGrid minItemWidth={340}>
            {group.map((p) => {
              const ozet = sonAnalizOzeti(hastaninSonAnalizi(sonAnalizler, p));
              // Tüm Klinik görünümünde kaydı hangi hekimin oluşturduğunu göster.
              const kaydeden = etkinScope === "all" ? p.operator_email : null;
              // Araştırma örneğinde yazacak hiçbir bilgi yoksa bilgi şeridi (boş koyu bant) çizilmez; klinikte Kilo / Yaş hep yazılır.
              const hasDetails = !arastirmaProfili || !!(p.owner || p.vet_contact || kaydeden || ozet);
              return (
              // key olarak p.id (idx değil) — silme/eklemede doğru DOM diff.
              <Card key={p.id || p.name} style={styles.patientCard}>
                <View style={styles.cardHeader}>
                  <View style={styles.headerLeft}>
                    {secim.secimModu ? (
                      <TouchableOpacity
                        style={[styles.onayKutusu, secim.secilimi(p.id || p.name || "") && styles.onayKutusuSecili]}
                        onPress={() => secim.degistir(p.id || p.name || "")}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: secim.secilimi(p.id || p.name || "") }}
                        accessibilityLabel={t("hasta.liste.secimEtiketi", { name: p.name })}
                        testID={`hasta-secim-${p.id || p.name}`}
                      >
                        {secim.secilimi(p.id || p.name || "") ? <Check color={colors.white} size={16} /> : null}
                      </TouchableOpacity>
                    ) : (
                      <User color={colors.primary} size={24} />
                    )}
                    {/* UX-024: kartın ad / tür alanına dokununca hasta sayfası açılır (seçim kipinde SEÇER — iki eylem aynı dokunuşa bindirilmez). */}
                    <TouchableOpacity
                      style={styles.headerText}
                      onPress={() => (secim.secimModu ? secim.degistir(p.id || p.name || "") : setAcikHasta(p))}
                      accessibilityRole="button"
                      accessibilityLabel={secim.secimModu ? t("hasta.liste.secimEtiketi", { name: p.name }) : seanslarGorunur ? t("hasta.sayfa.acEtiketi", { name: p.name }) : t("hasta.sayfa.acEtiketiSeanssiz", { name: p.name })}
                      testID={`hasta-kart-${p.id || p.name}`}
                    >
                      <Text style={styles.patientName} numberOfLines={1}>{p.name}</Text>
                      {/* SHP-12 d: tür / ırk boşken tek başına "·" yazmaz — yalnız dolu olanlar. */}
                      {turIrk(p) ? <Text style={styles.patientSub} numberOfLines={1}>{turIrk(p)}</Text> : null}
                    </TouchableOpacity>
                  </View>
                  <View style={styles.actions}>
                    {/* Seans Başlat yalnız control erişimi olan profillere (vet) — araştırma modu control'e
                        giremez, buton effectiveRoute kapısında dashboard'a düşen çıkmaz-sokaktı (UX + tutarlılık). */}
                    {/* a11y: ikon-only butonlarda etiket/rol YOKTU → ekran okuyucu yalnız "buton"
                        diyordu; hangi hastaya ait olduğu da belirsizdi. Dokunma hedefi de 44pt'nin
                        altındaydı (actionBtnIcon minWidth/minHeight ile büyütüldü). */}
                    {canAccess(userMode, "control") && (
                      <TouchableOpacity onPress={() => handleStartSession(p)} style={styles.actionBtnIcon}
                        accessibilityRole="button" accessibilityLabel={t("hasta.liste.seansBaslatEtiketi", { name: p.name })}>
                        <Activity color={colors.success} size={20} />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity onPress={() => handleEdit(p)} style={styles.actionBtnIcon}
                      accessibilityRole="button" accessibilityLabel={t("hasta.liste.duzenleEtiketi", { name: p.name })}>
                      <Edit color={colors.primary} size={20} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDelete(p.id!)} style={styles.actionBtnIcon}
                      accessibilityRole="button" accessibilityLabel={t("hasta.liste.silEtiketi", { name: p.name })}>
                      <Trash2 color={colors.danger} size={20} />
                    </TouchableOpacity>
                  </View>
                </View>
                {hasDetails ? (
                <View style={styles.detailsRow} testID={`hasta-bilgi-${p.id || p.name}`}>
                  {arastirmaProfili ? (
                    <>
                      {/* UX-040: örnek kartı "Sahip / Kilo: - kg / Yaş" yazmaz — Grup ve Not (doluysa). */}
                      {p.owner ? <Text style={styles.detailText} numberOfLines={1}>{t("hasta.kart.grup", { grup: p.owner })}</Text> : null}
                      {p.vet_contact ? <Text style={styles.detailText} numberOfLines={2}>{t("hasta.kart.not", { not: p.vet_contact })}</Text> : null}
                    </>
                  ) : (
                    <>
                      {/* UX-058: ev sahibinin KENDİ hayvanında "Sahip: Belirtilmemiş / Demo" anlamsız — satır yalnız klinikte. */}
                      {!evSahibi ? (
                        <Text style={styles.detailText} numberOfLines={1}>{t("hasta.kart.sahip")}<Text style={{fontWeight: "bold"}}>{p.owner || t("hasta.kart.belirtilmemis")}</Text></Text>
                      ) : null}
                      <Text style={styles.detailText}>{t("hasta.kart.kilo", { kilo: p.weight || "-" })}</Text>
                      <Text style={styles.detailText}>{t("hasta.kart.yas", { yas: yasMetni(p.age) })}</Text>
                    </>
                  )}
                  {kaydeden ? <Text style={styles.detailText} numberOfLines={1}>{t("hasta.kart.kaydeden", { eposta: kaydeden })}</Text> : null}
                  {/* ⚠️ Son analiz özeti — önce hasta KİMLİĞİ, bulunamazsa ADI ile eşlenir
                      (2026-09-12 taşıması). Kimlik aynı adlı iki hayvanı AYIRIR; ad yedeği,
                      taşımanın bilerek kimliksiz bıraktığı ESKİ kayıtlar için gereklidir. */}
                  {ozet ? (
                    <Text style={styles.sonAnaliz} numberOfLines={2} testID={`hasta-son-analiz-${p.id || p.name}`}>
                      {t("hasta.kart.sonAnaliz", { ozet })}
                    </Text>
                  ) : null}
                </View>
                ) : null}
              </Card>
              );
            })}
          </ResponsiveGrid>
          </Fragment>
          ))}
          </>
        )}

        {hiddenCount > 0 && (
          <TouchableOpacity
            style={styles.loadMoreBtn}
            onPress={() => setVisibleCount((n) => n + PAGE)}
            accessibilityRole="button"
            accessibilityLabel={t("hasta.liste.dahaFazlaEtiketi", { count: hiddenCount })}
          >
            <Text style={styles.loadMoreText}>{t("hasta.dahaFazla.metin", { count: hiddenCount })}</Text>
          </TouchableOpacity>
        )}
      </View>
      {acikHasta ? hastaSayfasi(acikHasta) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Seçim onay kutusu — `User` ikonunun YERİNE geçer (satır kaymasın). Dokunma hedefi
  // `touch.min`den küçük olamaz: kaza SEÇİMİ yanlış kaydı silmeye götürür.
  onayKutusu: {
    width: touch.min,
    height: touch.min,
    borderRadius: rs(6),
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  onayKutusuSecili: { backgroundColor: colors.primary, borderColor: colors.primary },
  sonAnaliz: { color: colors.primary, fontSize: typography.small, fontWeight: "600", width: "100%" },
  container: { flex: 1, gap: spacing.lg, width: "100%", maxWidth: layoutMax.icerik, alignSelf: "center" },
  // UX-076 (R243 E:G5-H): dokunma hedefi tabanı `touch.min` (≥ 44 px) — giriş kutuları ~39 px, kapsam sekmeleri / "daha fazla" tabansızdı.
  loadMoreBtn: {
    marginTop: spacing.md, paddingVertical: spacing.md, alignItems: "center", justifyContent: "center", minHeight: touch.min,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgAlt,
  },
  loadMoreText: { color: colors.primary, fontWeight: "700", fontSize: typography.small },
  header: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", gap: spacing.md },
  headerButonlari: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.sm },
  formCard: { gap: spacing.md, backgroundColor: colors.bgAlt, borderColor: colors.primarySoft, borderWidth: 1 },
  formTitle: { color: colors.primary, fontSize: typography.subtitle, fontWeight: "700" },
  alan: { gap: rs(4) },
  cipSatiri: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  yasSatiri: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm },
  yasKutusu: { flexGrow: 1, flexBasis: rs(120) },
  alanEtiketi: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "700" },
  optional: { fontWeight: "400" },
  input: { backgroundColor: colors.bg, color: colors.text, padding: spacing.md, minHeight: touch.min, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  saveBtn: { marginTop: spacing.sm },
  segment: { flexDirection: "row", backgroundColor: colors.bgAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: rs(4), gap: rs(4) },
  segmentBtn: { flex: 1, paddingVertical: spacing.sm, minHeight: touch.min, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  // INC-D-5 (UX-075 kalanı): `primary` zemin + beyaz yazı 3,2:1 → `primaryStrong` 5,4:1 (WCAG AA metin ≥ 4,5:1).
  segmentBtnActive: { backgroundColor: colors.primaryStrong },
  segmentText: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "700" },
  segmentTextActive: { color: colors.white },
  searchBox: { flexDirection: "row", alignItems: "center", backgroundColor: colors.bgAlt, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, height: rs(48), minHeight: touch.min, gap: spacing.sm },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body },
  // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı rs(160)+güvenli alan (mobil) /
  // rs(84) (masaüstü) veriyor. Ekranın kendi paddingBottom'ı bunun ÜSTÜNE binip sayfa sonunda
  // ~200 px ölü alan bırakıyordu.
  list: { gap: spacing.md },
  patientCard: { gap: spacing.md },
  // SHP-13 f (telefon 360: ad / ırk "Bon…" — üç eylem simgesi yer yiyordu): satır SARAR; ad bloğunun tabanı `AD_TABANI` — sığmazsa eylemler
  // alt satıra iner (ad tam genişlik alır), geniş kartta tek satır kalır. Eskiden `flex: 1` (taban 0) adı simgelerin yanına sıkıştırıyordu.
  cardHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  headerLeft: { flexGrow: 1, flexShrink: 1, flexBasis: AD_TABANI, minWidth: AD_TABANI, flexDirection: "row", alignItems: "center", gap: spacing.md },
  // UX-024: ad / tür alanı artık dokunulabilir (hasta sayfası) → dokunma tabanı.
  headerText: { flex: 1, minWidth: rs(0), minHeight: touch.min, justifyContent: "center" },
  patientName: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  patientSub: { color: colors.textMuted, fontSize: typography.small, marginTop: 2 },
  detailsRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, backgroundColor: colors.bgAlt, padding: spacing.sm, borderRadius: radius.sm },
  detailText: { color: colors.textMuted, fontSize: typography.caption },
  emptyText: { color: colors.textMuted, textAlign: "center", marginTop: spacing.xl },
  sayac: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600" },
  stateBox: { alignItems: "center", justifyContent: "center", gap: spacing.md, marginTop: spacing.xl },
  actions: { flexDirection: "row", gap: spacing.sm, marginLeft: "auto" },
  // WCAG 2.5.5 / platform kılavuzu: minimum 44pt dokunma hedefi. `padding: xs` ile ~28px kalıyordu
  // ve üç yıkıcı-yakın buton (sil / düzenle / seans başlat) yan yana duruyordu → yanlış dokunuş.
  actionBtnIcon: { padding: spacing.xs, minWidth: touch.min, minHeight: touch.min, alignItems: "center", justifyContent: "center" }
});

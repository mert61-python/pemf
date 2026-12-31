// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Hastalar ekranı FORMU: UX-115 (kutunun üstünde kalıcı etiket; klavyede "İleri" sonraki kutuya, sonuncuda kaydet) ·
 * UX-025 (veteriner profilinde "Veteriner iletişim telefonu" yok; ev sahibinde kalır) · UX-012 (tür çipi, yaş sayı + yıl / ay, kayıt YIL
 * ondalık, örnekli hata, kartta okunur yaş; doz riski: yaş seansa GİTMEZ) · UX-040 (araştırma ÖRNEK formu — mevcut sütunlara eşleme, göç YOK) ·
 * UX-110 (PatientScreen kolu: ev sahibinin yeni hayvanı SEÇİLİ döner).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`) okunur; profil `useUserMode` sahtesiyle seçilir (ortak yardımcılar `patientScreenRig`).
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockNavigate = jest.fn();
const mockSecHasta = jest.fn();
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSecHasta }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
let mockMasaustu = true;
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => mockMasaustu }));


import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { TextInput } from "react-native";
import i18n from "i18next";

import { sonrakiKutu, turKipiBul } from "@/components/domain/PatientForm";
import { PatientScreen, gorunurAlan, yasMetni } from "@/screens/PatientScreen";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { ARASTIRMA, HASTA, SAHIP, VET, ciftTikPayi, type Hasta, type Kip } from "./patientScreenRig";
import { openPatient } from "./patientSheet";

function liste(hastalar: Hasta[]) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: hastalar } : null));
}

async function ekran(hastalar: Hasta[] = [HASTA("h1", "Mia")], kip: Kip = VET) {
  mockKip = kip;
  liste(hastalar);
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockKip = VET;
  mockMasaustu = true;
  mockToast.mockClear();
  mockNavigate.mockClear();
  mockSecHasta.mockClear();
  mockApiPost.mockClear();
});

async function formAc(kip: Kip = VET) {
  const u = await ekran([HASTA("h1", "Mia")], kip);
  // UX-058: ev sahibinde düğme "Hayvan Ekle"
  fireEvent.press(u.getByText(i18n.t(kip === SAHIP ? "hasta.sozluk.sahip.ekle" : "hasta.sozluk.klinikEkran.yeniKayit")));
  return u;
}

/** BG88: kayıt reddinde nedeni ekran yazar. */
const KAYIT_SECENEGI = expect.objectContaining({ gerekceyiCagiranGosterir: true });

describe("UX-115 — kalıcı etiket ve klavye 'İleri' zinciri", () => {
  it("KRİTİK: her kutunun ÜSTÜNDE kalıcı etiket — yazınca da görünür (yer tutucu kaybolsa da kutunun ne olduğu okunur)", async () => {
    const u = await formAc();
    for (const k of ["hasta.form.adEtiketi", "hasta.form.irkEtiketi", "hasta.form.kiloEtiketi", "hasta.form.sahipEtiketi"] as const) {
      const etiket = i18n.t(k);
      fireEvent.changeText(u.getByLabelText(etiket), "x");
      const yazi = k === "hasta.form.adEtiketi" ? etiket : `${etiket} (${i18n.t("hasta.form.istegeBagli")})`; // BG44
      expect([k, u.queryAllByText(yazi).length]).toEqual([k, 1]); // görünür Text (erişilebilirlik adı ayrıca)
    }
  });

  it("KRİTİK: 'İleri' sonraki kutuya odaklanır; sonuncuda 'Bitti' kaydeder (ayrı Kaydet dokunuşu gerekmez)", async () => {
    const u = await formAc();
    const kutular = u.UNSAFE_getAllByType(TextInput).filter((k) => k.props.returnKeyType !== undefined);
    expect(kutular.length).toBeGreaterThanOrEqual(5);
    const son = kutular[kutular.length - 1];
    expect(kutular.slice(0, -1).map((k) => k.props.returnKeyType)).toEqual(kutular.slice(0, -1).map(() => "next"));
    expect(son.props.returnKeyType).toBe("done");
    // Sıra kuralı saf işlevde (çizilmemiş kutu atlanır; sonuncudan sonra yok):
    expect(sonrakiKutu(["ad", null, "irk", undefined, "kilo"], 0)).toBe("irk"); // çizilmemiş kutu atlanır
    expect(sonrakiKutu(["ad", null, "irk", undefined, "kilo"], 2)).toBe("kilo");
    expect(sonrakiKutu(["ad", "irk"], 1)).toBeNull(); // sonuncudan sonra yok (son kutu kaydeder)
    expect(sonrakiKutu(["ad", "irk"], 0)).toBe("irk"); // KENDİSİ / öncesi DEĞİL
    // INC-E-25 (5) (E-G5H-T1): sahte TextInput'ların `focus`'u ORTAK bir jest.fn — sayaç HANGİ kutunun odaklandığını söylemez (eskiden
    // `sonrakiKutuyaGec(i + 1)` / `girdiler.current[i + 1] = r` mutantı yeşil kalıyordu). Çağrının `this`'i (`mock.contexts`) söyler →
    // çağrı yerinin dizini de bağlanır: Ad'da "İleri" → 2. kutu, 2.'de → 3. kutu.
    const odak = (kutular[1].instance as { focus: jest.Mock }).focus;
    for (const i of [0, 1]) {
      odak.mockClear();
      fireEvent(kutular[i], "submitEditing");
      expect([i, odak.mock.contexts.length, odak.mock.contexts[0] === kutular[i + 1].instance]).toEqual([i, 1, true]);
    }
    expect(mockApiPost).not.toHaveBeenCalled(); // ara kutu kaydetmez
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Pamuk");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await act(async () => { fireEvent(son, "submitEditing"); });
    expect(mockApiPost).toHaveBeenCalledWith("/patients", expect.objectContaining({ name: "Pamuk", species: "Kedi" }), { status: "error" }, KAYIT_SECENEGI);
  });
});

describe("UX-025 — veteriner formunda 'Veteriner iletişim telefonu' yok", () => {
  // ⚠️ Y659: bu iddia yalnız arayüzün GÖNDERMEDİĞİNİ sınar; gönderilmeyen alanın sunucuda GERÇEKTEN korunduğu (uç düzeyi, gerçek DB)
  // `backend/server/tests/test_patient_edit_unsent_field_kept_Y659.py` — R4a7-TD-1: uç eskiden gönderilmeyen alanı "" yazıp SİLİYORDU.
  it("KRİTİK: veteriner profilinde kutu YOK; düzenlemede kayıtlı değer gönderilmez (korunur)", async () => {
    expect(gorunurAlan("vet_contact", { veteriner: true })).toBe(false);
    const u = await formAc(VET);
    expect(u.queryByLabelText(i18n.t("hasta.form.vetTelEtiketi"))).toBeNull();
    expect(u.queryByText(i18n.t("hasta.form.vetTelEtiketi"))).toBeNull();
    u.unmount();
    mockKip = VET;
    liste([HASTA("h1", "Mia", { vet_contact: "0232 111" })]);
    const d = render(<PatientScreen />);
    await act(async () => {});
    await openPatient(d, "Mia");
    fireEvent.press(d.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.irkEtiketi")), "Van");
    await act(async () => { fireEvent.press(d.getByText(i18n.t("guncelleme.guncelle"))); });
    const govde = mockApiPost.mock.calls.find((c) => c[0] === "/patients")?.[1] as Record<string, string>;
    expect(govde).toEqual(expect.objectContaining({ id: "h1", breed: "Van" }));
    expect(govde).not.toHaveProperty("vet_contact"); // gizli alanın değeri ezilmez
  });

  it("KARŞIT: ev sahibi profilinde kutu KALIR (kendi veterinerinin telefonu)", async () => {
    expect(gorunurAlan("vet_contact", { veteriner: false })).toBe(true);
    expect(gorunurAlan("owner", { veteriner: true })).toBe(true);
    const u = await formAc(SAHIP);
    expect(u.queryByLabelText(i18n.t("hasta.form.vetTelEtiketi"))).not.toBeNull();
  });
});

describe("UX-012 — tür çipi, yaş birimi, yıl cinsinden ondalık kayıt", () => {
  // INC-E-25 (2) (E-G5H-2 / PUI-5): düzenlemede birim "yıl"a sıfırlanıyordu → "4 ay" kaydı formda "0.33 yıl"; kart "4 ay" dediği için "ay"a
  // basan kullanıcı yaşı sessizce 0.03 yıla (≈ 10 gün) indiriyordu. Kural: ay karşılığı BİREBİR geri dönen kayıt "4 + ay" ile açılır.
  const duzenle = async (yas: string) => {
    const u = await ekran([HASTA("h1", "Mia", { age: yas })]);
    await openPatient(u, "Mia");
    fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    return u;
  };
  const yasKutusu = (u: Awaited<ReturnType<typeof ekran>>) => u.getByLabelText(i18n.t("hasta.form.yasEtiketi"));
  const secili = (u: Awaited<ReturnType<typeof ekran>>, b: "yil" | "ay") => u.getByTestId(`hasta-yas-birimi-${b}`).props.accessibilityState?.selected;

  it("KRİTİK INC-E-25 (2): '4 ay' (0.33) kaydı düzenlemede '4' + 'ay' açılır; yalnız kilo değişince yaş GÖNDERİLMEZ (sessizce değişmez)", async () => {
    const u = await duzenle("0.33");
    expect(yasKutusu(u).props.value).toBe("4");
    expect([secili(u, "ay"), secili(u, "yil")]).toEqual([true, false]);
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.kiloEtiketi")), "3.5");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
    const govde = mockApiPost.mock.calls.at(-1)?.[1] as Record<string, string>;
    expect(govde).toEqual({ id: "h1", weight: "3.5" });
  });

  it("KRİTİK (2.4.5 #5): yaş ve kilo kutuda dilin ondalık ayracıyla açılır; dokunulmayan ikisi de GÖNDERİLMEZ, değişen noktayla gider", async () => {
    const edit = async () => {
      const u = await ekran([HASTA("h1", "Mia", { age: "2.5", weight: "4.2" })]);
      await openPatient(u, "Mia");
      fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
      return u;
    };
    const save = async (u: Awaited<ReturnType<typeof ekran>>) => {
      await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
      return mockApiPost.mock.calls.at(-1)?.[1];
    };
    const weight = (u: Awaited<ReturnType<typeof ekran>>) => u.getByLabelText(i18n.t("hasta.form.kiloEtiketi"));
    let u = await edit();
    expect([yasKutusu(u).props.value, weight(u).props.value]).toEqual(["2,5", "4,2"]);
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Mia 2");
    expect(await save(u)).toEqual({ id: "h1", name: "Mia 2" });
    u.unmount();
    u = await edit();
    fireEvent.changeText(weight(u), "4,3");
    expect(await save(u)).toEqual({ id: "h1", weight: "4.3" });
  });

  it("INC-E-25 (2): ay karşılığı birebir dönmeyen eski kayıt (0.4) YIL kalır — kaydetmede 0.42'ye yuvarlanmaz; 1 yaş ve üstü yıl", async () => {
    const a = await duzenle("0.4");
    expect([yasKutusu(a).props.value, secili(a, "yil")]).toEqual(["0,4", true]); // 2.4.5 #5: kutu ekranın diliyle yazar; dokunulmayan yaş yine gönderilmez
    await act(async () => { fireEvent.press(a.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockApiPost.mock.calls.at(-1)?.[1]).toEqual({ id: "h1" });
    a.unmount();
    const b = await duzenle("3");
    expect([yasKutusu(b).props.value, secili(b, "yil")]).toEqual(["3", true]);
    b.unmount();
    const bir = await duzenle("1"); // sınır: tam 1 yaş "12 ay" değil "1 yaş"
    expect([yasKutusu(bir).props.value, secili(bir, "yil")]).toEqual(["1", true]);
    bir.unmount();
    const c = await duzenle("");
    expect([yasKutusu(c).props.value, secili(c, "yil")]).toEqual(["", true]);
  });

  it("INC-E-25 (2): 6 ay (0.5) ve 1 ay (0.08) da ay olarak açılır; ay → yıl elle değiştirilirse yeni değer gönderilir", async () => {
    const u = await duzenle("0.5");
    expect([yasKutusu(u).props.value, secili(u, "ay")]).toEqual(["6", true]);
    u.unmount();
    const v = await duzenle("0.08");
    expect([yasKutusu(v).props.value, secili(v, "ay")]).toEqual(["1", true]);
    fireEvent.press(v.getByTestId("hasta-yas-birimi-yil")); // bilinçli: "1 yaş"
    await act(async () => { fireEvent.press(v.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockApiPost.mock.calls.at(-1)?.[1]).toEqual({ id: "h1", age: "1" });
  });

  const depo = { setItem: async () => undefined };
  afterEach(async () => {
    __bayrakTestiAyarla(null);
    await act(async () => { await dilSec("tr", depo); });
  });

  it("KRİTİK: 'Kedi' çipi türü doldurur ve etkin görünür; 'Diğer' çip değerini boşaltır ve boş kutu açar", async () => {
    const u = await formAc();
    const kutu = () => u.queryByPlaceholderText(i18n.t("hasta.form.turYer"));
    const tur = () => kutu()?.props.value;
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    expect(kutu()).toBeNull(); // hazır türde yazı kutusu yok
    expect(u.getByTestId("hasta-tur-kedi").props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.press(u.getByTestId("hasta-tur-diger"));
    expect(tur()).toBe("");
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.turEtiketi")), "Tavşan");
    expect(u.getByTestId("hasta-tur-diger").props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.press(u.getByTestId("hasta-tur-diger")); // serbest metin silinmez
    expect(tur()).toBe("Tavşan");
    expect(turKipiBul("  köpek ", [{ anahtar: "kopek", etiket: "Köpek" }])).toBe("kopek");
    expect(turKipiBul("", [{ anahtar: "kopek", etiket: "Köpek" }])).toBeNull();
  });

  it("KRİTİK: 4 aylık yavru girilebilir — '4' + ay → kayıt YIL ondalık '0.33'; üst sınır yıl cinsinden (600 ay geçer, 601 ay hata)", async () => {
    const u = await formAc();
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Yavru");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    fireEvent.press(u.getByTestId("hasta-yas-birimi-ay"));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.yasEtiketi")), "601");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(mockToast).toHaveBeenLastCalledWith(i18n.t("hasta.form.yasAraligi"), "error");
    expect(i18n.t("hasta.form.yasAraligi")).toMatch(/ör\. 2/); // hata ÖRNEKLİ
    expect(mockApiPost).not.toHaveBeenCalled();
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.yasEtiketi")), "4");
    await ciftTikPayi();
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(mockApiPost).toHaveBeenCalledWith("/patients", expect.objectContaining({ name: "Yavru", species: "Kedi", age: "0.33" }), { status: "error" }, KAYIT_SECENEGI);
  });

  it("KARŞIT: yıl biriminde '2,5' → '2.5'; '51' yıl hata; 600 ay = 50 yıl geçer", async () => {
    const u = await formAc();
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Mia");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.yasEtiketi")), "51");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(mockApiPost).not.toHaveBeenCalled();
    fireEvent.press(u.getByTestId("hasta-yas-birimi-ay"));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.yasEtiketi")), "600");
    fireEvent.press(u.getByTestId("hasta-yas-birimi-yil"));
    fireEvent.press(u.getByTestId("hasta-yas-birimi-ay"));
    await ciftTikPayi();
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(mockApiPost).toHaveBeenLastCalledWith("/patients", expect.objectContaining({ age: "50" }), { status: "error" }, KAYIT_SECENEGI);
  });

  // ⚠️ Y659: bu iddia yalnız arayüzün GÖNDERMEDİĞİNİ sınar; gönderilmeyen alanın sunucuda GERÇEKTEN korunduğu (uç düzeyi, gerçek DB)
  // `backend/server/tests/test_patient_edit_unsent_field_kept_Y659.py` — R4a7-TD-1: uç eskiden gönderilmeyen alanı "" yazıp SİLİYORDU.
  it("KRİTİK: düzenlemede '36' ay = kayıtlı 3 yıl → yaş DEĞİŞMEDİ, gönderilmez", async () => {
    mockKip = VET;
    liste([HASTA("h1", "Mia", { age: "3" })]);
    const d = render(<PatientScreen />);
    await act(async () => {});
    await openPatient(d, "Mia");
    fireEvent.press(d.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    fireEvent.press(d.getByTestId("hasta-yas-birimi-ay"));
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.yasEtiketi")), "36");
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.irkEtiketi")), "Van");
    await act(async () => { fireEvent.press(d.getByText(i18n.t("guncelleme.guncelle"))); });
    const govde = mockApiPost.mock.calls.find((c) => c[0] === "/patients")?.[1] as Record<string, string>;
    expect(govde).toEqual(expect.objectContaining({ id: "h1", breed: "Van" }));
    expect(govde).not.toHaveProperty("age");
  });

  it.each([["2 yıl", "2", "hasta-yas-birimi-yil"], ["6 ay", "6", "hasta-yas-birimi-ay"]])("KRİTİK (Y806): kayıtlı «%s» kutuda «%s» açılır; başka alan düzenlenir, yaş GÖNDERİLMEZ (kayıt değişmez)", async (recorded, shown, unit) => {
    mockKip = VET;
    liste([HASTA("h1", "Mia", { age: recorded })]);
    const d = render(<PatientScreen />);
    await act(async () => {});
    await openPatient(d, "Mia");
    fireEvent.press(d.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    expect(d.getByLabelText(i18n.t("hasta.form.yasEtiketi")).props.value).toBe(shown);
    expect(d.getByTestId(unit).props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.irkEtiketi")), "Van");
    await act(async () => { fireEvent.press(d.getByText(i18n.t("guncelleme.guncelle"))); });
    const govde = mockApiPost.mock.calls.find((c) => c[0] === "/patients")?.[1] as Record<string, string>;
    expect(govde).toEqual(expect.objectContaining({ id: "h1", breed: "Van" }));
    expect(govde).not.toHaveProperty("age");
  });

  // Doz riski (yaş / kilo seans isteğine GİRMEZ) artık başlatma gövdesinde ölçülür: ControlScreen.UX004.sessionStart.
  it("K-b42 / BG2: kart 'Seans başlat' kimlikle birlikte sahibi, yaşı (kayıttaki YIL değeri) ve kiloyu da seçime taşır", async () => {
    const u = await ekran([HASTA("h1", "Yavru", { age: "0.33" })]);
    await openPatient(u, "Yavru");
    fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.seansBaslatEtiketi", { name: "Yavru" })));
    expect(mockSecHasta).toHaveBeenCalledWith({ id: "h1", name: "Yavru", species: "Kedi", breed: "Tekir", owner: "Ayşe", age: "0.33", weight: "4" });
    expect(mockNavigate).toHaveBeenCalledWith("control");
  });

  it("KRİTİK: kartta yaş okunur — '0.33' → '4 ay', '2.5' → '2,5 yaş'; eski serbest metin aynen; boş yaş yazılmaz (TR + EN)", async () => {
    expect([yasMetni("0.33"), yasMetni("2.5"), yasMetni("1"), yasMetni("0.01"), yasMetni("iki"), yasMetni(""), yasMetni(undefined)]).toEqual([
      "4 ay", "2,5 yaş", "1 yaş", "1 ay", "iki", "", "",
    ]);
    const u = await ekran([HASTA("h1", "Yavru", { age: "0.33" })]);
    expect(within(u.getByTestId("hasta-bilgi-h1")).queryByText("4 ay")).not.toBeNull(); // assert (getBy istisnası mutantı "ölçülemedi"ye düşürürdü)
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    expect([yasMetni("0.33"), yasMetni("2.5"), yasMetni("1"), yasMetni("0")]).toEqual(["4 months", "2.5 years", "1 year", "0 years"]);
  });
});

describe("UX-040 — araştırma örnek formu (önerilen (b): mevcut sütunlara eşleme, YENİ SÜTUN / GÖÇ YOK)", () => {
  const yeniOrnek = async () => {
    const u = await ekran([HASTA("o1", "Petri-1", { species: "Petri", breed: "HeLa", owner: "Deney", vet_contact: "24 sa", age: "", weight: "" })], ARASTIRMA);
    fireEvent.press(u.getByText(i18n.t("hasta.sozluk.arastirma.yeniKayit")));
    return u;
  };

  it("KRİTİK: form alanları Örnek adı · Örnek türü · Hücre hattı / fantom kodu · Grup · Not — yaş / kilo / sahip / e-posta YOK", async () => {
    const u = await yeniOrnek();
    for (const k of ["hasta.form.ornekAdEtiketi", "hasta.form.ornekTurEtiketi", "hasta.form.hucreHattiEtiketi", "hasta.form.grupEtiketi", "hasta.form.notEtiketi"] as const) {
      expect([k, u.queryByLabelText(i18n.t(k)) !== null]).toEqual([k, true]);
    }
    for (const k of ["hasta.form.yasEtiketi", "hasta.form.kiloEtiketi", "hasta.form.sahipEtiketi", "hasta.form.sahipEpostaEtiketi", "hasta.form.adEtiketi"] as const) {
      expect([k, u.queryByLabelText(i18n.t(k))]).toEqual([k, null]);
    }
    for (const id of ["hasta-tur-fantom", "hasta-tur-petri", "hasta-tur-doku", "hasta-tur-diger", "hasta-grup-deney", "hasta-grup-kontrol"]) {
      expect([id, u.queryByTestId(id) !== null]).toEqual([id, true]);
    }
    expect(u.queryByTestId("hasta-tur-kedi")).toBeNull();
  });

  it("KRİTİK: kayıt mevcut sütunlara gider — tür → species, hücre hattı → breed, grup → owner, not → vet_contact", async () => {
    const u = await yeniOrnek();
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.ornekAdEtiketi")), "Petri-2");
    fireEvent.press(u.getByTestId("hasta-tur-petri"));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.hucreHattiEtiketi")), "HeLa");
    fireEvent.press(u.getByTestId("hasta-grup-kontrol"));
    expect(u.getByTestId("hasta-grup-kontrol").props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.notEtiketi")), "24 saat inkübasyon");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    expect(mockApiPost).toHaveBeenCalledWith(
      "/patients",
      expect.objectContaining({ name: "Petri-2", species: i18n.t("hasta.form.turPetri"), breed: "HeLa", owner: i18n.t("hasta.form.grupKontrol"), vet_contact: "24 saat inkübasyon", age: "", weight: "" }),
      { status: "error" },
      KAYIT_SECENEGI,
    );
  });

  it("KRİTİK: örnek kartı 'Sahip / Kilo: - kg / Yaş' yazmaz — Grup ve Not yazar", async () => {
    const u = await ekran([HASTA("o1", "Petri-1", { species: "Petri", breed: "HeLa", owner: "Deney", vet_contact: "24 sa", age: "", weight: "" })], ARASTIRMA);
    const bilgi = within(u.getByTestId("hasta-bilgi-o1"));
    for (const metin of [i18n.t("hasta.form.grupEtiketi"), "Deney", i18n.t("hasta.form.notEtiketi"), "24 sa"]) expect(bilgi.queryByText(metin)).not.toBeNull();
    for (const k of ["hasta.kart.kiloAdi", "hasta.form.yasEtiketi", "hasta.kart.sahipAdi"] as const) expect([k, u.queryByText(i18n.t(k))]).toEqual([k, null]);
    expect(u.getByText("Petri · HeLa")).toBeTruthy();
  });

  // ⚠️ Y659: bu iddia yalnız arayüzün GÖNDERMEDİĞİNİ sınar; gönderilmeyen alanın sunucuda GERÇEKTEN korunduğu (uç düzeyi, gerçek DB)
  // `backend/server/tests/test_patient_edit_unsent_field_kept_Y659.py` — R4a7-TD-1: uç eskiden gönderilmeyen alanı "" yazıp SİLİYORDU.
  it("KRİTİK (kayıt bozulmaz): araştırmada eski kaydın gizli yaş / kilo değeri düzenlemede GÖNDERİLMEZ (korunur)", async () => {
    mockKip = ARASTIRMA;
    liste([HASTA("o9", "Eski", { age: "3", weight: "4" })]);
    const d = render(<PatientScreen />);
    await act(async () => {});
    await openPatient(d, "Eski");
    fireEvent.press(d.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Eski" })));
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.notEtiketi")), "yeni not");
    await act(async () => { fireEvent.press(d.getByText(i18n.t("guncelleme.guncelle"))); });
    const govde = mockApiPost.mock.calls.find((c) => c[0] === "/patients")?.[1] as Record<string, string>;
    expect(govde).toEqual(expect.objectContaining({ id: "o9", vet_contact: "yeni not" }));
    expect(Object.keys(govde).filter((k) => ["age", "weight", "owner_email"].includes(k))).toEqual([]);
  });

  it("KARŞIT: veteriner formunda ve satırında Kilo, Yaş, Sahip var; grup çipi yok", async () => {
    const u = await formAc(VET);
    expect(u.queryByLabelText(i18n.t("hasta.form.kiloEtiketi"))).not.toBeNull();
    expect(u.queryByTestId("hasta-grup-deney")).toBeNull();
    expect(u.queryByLabelText(i18n.t("hasta.form.notEtiketi"))).toBeNull();
    fireEvent.press(u.getByText(i18n.t("ayarlar.iptal")));
    const bilgi = within(u.getByTestId("hasta-bilgi-h1"));
    for (const metin of ["4 kg", "3 yaş", "Ayşe"]) expect([metin, bilgi.queryByText(metin) !== null]).toEqual([metin, true]);
  });
});

describe("UX-110 (PatientScreen kolu) — ev sahibinin yeni hayvanı SEÇİLİ olur", () => {
  const ekle = async (kip: Kip, yanit: Record<string, unknown>) => {
    const u = await formAc(kip);
    mockApiPost.mockImplementationOnce(async () => yanit);
    // INC-E-24: ev sahibinde ad kutusunun etiketi "Hayvan adı" (profile göre)
    fireEvent.changeText(u.getByLabelText(i18n.t(kip === SAHIP ? "hasta.form.sahip.adEtiketi" : "hasta.form.adEtiketi")), "Pamuk");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    return u;
  };

  it("KRİTİK: ev sahibi yeni hayvanı kaydedince sunucunun kimliğiyle SEÇİLİ (Teşhis'e dönünce yeniden seçmez)", async () => {
    await ekle(SAHIP, { status: "success", patient_id: "p9" });
    expect(mockSecHasta).toHaveBeenCalledWith({ id: "p9", name: "Pamuk", species: i18n.t("hasta.form.turKedi"), kendiliginden: "pet_owner" });
  });

  it("KARŞIT: veteriner eklemesi, kimliksiz yanıt ve başarısız kayıt seçimi DEĞİŞTİRMEZ", async () => {
    const v = await ekle(VET, { status: "success", patient_id: "p9" });
    v.unmount();
    const k = await ekle(SAHIP, { status: "success" });
    k.unmount();
    await ekle(SAHIP, { status: "error" });
    expect(mockSecHasta).not.toHaveBeenCalled();
  });

  it("KARŞIT: ev sahibinin DÜZENLEMESİ seçimi değiştirmez", async () => {
    mockKip = SAHIP;
    liste([HASTA("h1", "Mia")]);
    const d = render(<PatientScreen />);
    await act(async () => {});
    await openPatient(d, "Mia");
    fireEvent.press(d.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    fireEvent.changeText(d.getByLabelText(i18n.t("hasta.form.irkEtiketi")), "Van");
    mockApiPost.mockImplementationOnce(async () => ({ status: "success", patient_id: "h1" }));
    await act(async () => { fireEvent.press(d.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockApiPost).toHaveBeenCalled();
    expect(mockSecHasta).not.toHaveBeenCalled();
  });
});

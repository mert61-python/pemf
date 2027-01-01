// Author: mertaygn, cglrgrkn
/**
 * INC-E-25 (3) + (9) (Y647, erken inceleme `E-G5-H.md` E-G5H-5 · PUI-3 · PUI-4 · X2) — Hastalar formunun tür / grup ÇİPLERİ:
 *  (3) etkin çip büyük / küçük harfe duyarsız bulunuyordu ama "Diğer" duyarlı karşılaştırıyordu ("kedi" kaydında "Diğer" hiçbir şey yapmıyordu);
 *      "Diğer"e basınca çip seçili GÖRÜNMÜYORDU (tür boşalınca etkin çip yok); eşleşme yalnız o anki dilin etiketiyle (TR'de kaydedilen
 *      "Kedi" EN arayüzde "Other" görünüyordu). Kural: çip TR + EN etiketinin ikisiyle de, harf duyarsız eşleşir; "Diğer" basıldığı anda seçili.
 *  (9) araştırmada grup çipleri "Deney" / "Kontrol" menüdeki "Deney" (seans ekranı) ile çakışıyordu → "Deney grubu" / "Kontrol grubu"
 *      (EN "Experimental group" / "Control group" — Y647'nin önerdiği "Treatment group" K-4 terim kapısına takılır: EN'de "treatment"
 *      tedavi iddiası sayılır, TR'de karşılığı yok) — Y647 karar.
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
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockKip: { userMode: string; isExpert: boolean; isResearcher: boolean } = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { ARASTIRMA, HASTA, VET, type Kip } from "./patientScreenRig";
import { openPatient } from "./patientSheet";

async function duzenle(kip: Kip, ek: Record<string, string>) {
  mockKip = kip;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: [HASTA("h1", "Mia", ek)] } : null));
  const u = render(<PatientScreen />);
  await act(async () => {});
  await openPatient(u, "Mia");
  fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
  return u;
}
const secili = (u: Awaited<ReturnType<typeof duzenle>>, id: string) => !!u.getByTestId(id).props.accessibilityState?.selected;
/** Yazı kutusu yalnız "Diğer"de çizilir; hazır türde yoktur (undefined). */
const tur = (u: Awaited<ReturnType<typeof duzenle>>) => u.queryByPlaceholderText(i18n.t("hasta.form.turYer"))?.props.value;

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

describe("INC-E-25 (3) — tür çipi", () => {
  it("KRİTİK: küçük harfli eski kayıt 'kedi' → 'Kedi' etkin; 'Diğer' türü BOŞALTIR ve o anda SEÇİLİ görünür", async () => {
    const u = await duzenle(VET, { species: "kedi" });
    expect([secili(u, "hasta-tur-kedi"), secili(u, "hasta-tur-diger")]).toEqual([true, false]);
    fireEvent.press(u.getByTestId("hasta-tur-diger"));
    expect(tur(u)).toBe("");
    expect([secili(u, "hasta-tur-kedi"), secili(u, "hasta-tur-diger")]).toEqual([false, true]);
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    expect([tur(u), secili(u, "hasta-tur-kedi"), secili(u, "hasta-tur-diger")]).toEqual([undefined, true, false]);
    // tür zorunlu: ikinci basış seçimi KALDIRMAZ
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    expect([secili(u, "hasta-tur-kedi"), secili(u, "hasta-tur-diger")]).toEqual([true, false]);
  });

  it("KRİTİK: dilden bağımsız — TR'de kaydedilen 'Kedi' EN arayüzde 'Cat' çipiyle etkin ('Other' DEĞİL); TR'de 'cat' → 'Kedi'", async () => {
    __bayrakTestiAyarla(true);
    await i18n.changeLanguage("en");
    const u = await duzenle(VET, { species: "Kedi" });
    expect([secili(u, "hasta-tur-kedi"), secili(u, "hasta-tur-diger")]).toEqual([true, false]);
    u.unmount();
    __bayrakTestiAyarla(null);
    await i18n.changeLanguage("tr");
    const v = await duzenle(VET, { species: " cat " });
    expect(secili(v, "hasta-tur-kedi")).toBe(true);
  });

  it("KARŞIT: serbest metin (Tavşan) 'Diğer' ile etkin; 'Diğer' serbest metni SİLMEZ; yeni formda 'Diğer' önceden seçili kalmaz", async () => {
    const u = await duzenle(VET, { species: "Tavşan" });
    expect(secili(u, "hasta-tur-diger")).toBe(true);
    fireEvent.press(u.getByTestId("hasta-tur-diger"));
    expect(tur(u)).toBe("Tavşan");
    u.unmount();
    const v = await duzenle(VET, { species: "Kedi" });
    fireEvent.press(v.getByTestId("hasta-tur-diger"));
    expect(secili(v, "hasta-tur-diger")).toBe(true);
    fireEvent.press(v.getByText(i18n.t("ayarlar.iptal")));
    fireEvent.press(v.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit")));
    expect(secili(v, "hasta-tur-diger")).toBe(false); // yeni boş form: hiçbir çip seçili değil
  });
});

describe("INC-E-25 (9) — araştırma grup çipleri", () => {
  it("KRİTİK: 'Deney grubu' / 'Kontrol grubu' (menüdeki 'Deney' ile karışmaz); seçilen etiket kaydedilir; harf duyarsız etkin", async () => {
    const u = await duzenle(ARASTIRMA, { owner: "kontrol grubu" });
    expect(u.queryByText("Deney grubu")).not.toBeNull();
    expect(u.queryByText("Kontrol grubu")).not.toBeNull();
    expect(u.queryByText("Deney")).toBeNull();
    expect([secili(u, "hasta-grup-kontrol"), secili(u, "hasta-grup-deney")]).toEqual([true, false]);
    fireEvent.press(u.getByTestId("hasta-grup-deney"));
    await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockApiPost.mock.calls.at(-1)?.[1]).toEqual({ id: "h1", owner: "Deney grubu" });
  });

  it("EN: 'Experimental group' / 'Control group'; TR'de kaydedilen 'Deney grubu' EN'de 'Experimental group' çipiyle etkin", async () => {
    __bayrakTestiAyarla(true);
    await i18n.changeLanguage("en");
    const u = await duzenle(ARASTIRMA, { owner: "Deney grubu" });
    expect(u.queryByText("Experimental group")).not.toBeNull();
    expect(u.queryByText("Control group")).not.toBeNull();
    expect(secili(u, "hasta-grup-deney")).toBe(true);
  });

  // INC-E-34 (3) (Y679, E-G5b-5 G5b5-D4): yer tutucu "Grup (ör. Deney)" idi, çip "Deney grubu" — örneğe uyup "Deney" yazan araştırmacıda hiçbir
  // çip etkin görünmüyor, aynı kol "Deney" / "Deney grubu" diye ikiye bölünüyordu. 2.4.5 (göz PC 12): kutu "Diğer" içindir, örneği çiplerin HİÇBİRİ değildir;
  // çipin etiketi elle yazılırsa o çip yine etkin olur.
  it.each(["tr", "en"] as const)("KRİTİK INC-E-34 (3) (%s): grup kutusunun örneği çiplerden biri değil; çip etiketi elle yazılınca o çip etkin", async (dil) => {
    if (dil === "en") __bayrakTestiAyarla(true);
    await i18n.changeLanguage(dil);
    const u = await duzenle(ARASTIRMA, {});
    const kutu = u.getByLabelText(i18n.t("hasta.form.grupEtiketi"));
    const ornek = String(kutu.props.placeholder).match(/\((?:ör\.|e\.g\.)\s*(.+)\)$/)?.[1];
    expect(ornek).toBeTruthy();
    expect([i18n.t("hasta.form.grupDeney"), i18n.t("hasta.form.grupKontrol")]).not.toContain(ornek);
    fireEvent.changeText(kutu, i18n.t("hasta.form.grupDeney"));
    expect(secili(u, "hasta-grup-deney")).toBe(true);
  });
});

describe("INC-E-25 (4) — araştırma formu GİZLİ alanları denetlemez (E-G5H-R1)", () => {
  beforeEach(() => { mockToast.mockClear(); mockApiPost.mockClear(); });
  // Araştırma ÖRNEK formu yaş / kilo / sahip e-postası kutularını çizmiyor ama kaydetmede bu GİZLİ alanların denetimi koşuyordu → kayıtlı
  // değeri geçersiz eski örnek ("2 yaş" — bulut eşitlemesi / eski sürüm) hiç düzenlenemiyordu: ileti ekranda OLMAYAN kutuyu düzeltmeyi istiyor.
  it("KRİTİK: araştırmada geçersiz gizli yaş / kilo / e-posta düzenlemeyi ENGELLEMEZ — yalnız değişen 'Not' gönderilir", async () => {
    const u = await duzenle(ARASTIRMA, { age: "2 yaş", weight: "300", owner_email: "bozuk" });
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.notEtiketi")), "48 sa");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockToast.mock.calls.filter((c) => c[1] === "error")).toEqual([]);
    expect(mockApiPost.mock.calls.at(-1)?.[1]).toEqual({ id: "h1", vet_contact: "48 sa" });
  });

  it("KRİTİK Y806: veterinerde «2 yaş» yazılmış eski kayıt da düzenlenir — kutuda 2 yazar, dokunulmayan yaş gönderilmez", async () => {
    const u = await duzenle(VET, { age: "2 yaş" });
    expect(u.getByLabelText(i18n.t("hasta.form.yasEtiketi")).props.value).toBe("2");
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.kiloEtiketi")), "5");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockApiPost.mock.calls.at(-1)?.[1]).toEqual({ id: "h1", weight: "5" });
  });

  it("KARŞIT: veterinerde okunamayan yaş görünür kutuda — denetim KALIR (istek gitmez, örnekli ileti)", async () => {
    const u = await duzenle(VET, { age: "yavru" });
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.kiloEtiketi")), "5");
    await act(async () => { fireEvent.press(u.getByText(i18n.t("guncelleme.guncelle"))); });
    expect(mockToast).toHaveBeenCalledWith(i18n.t("hasta.form.yasAraligi"), "error");
    expect(mockApiPost).not.toHaveBeenCalled();
  });
});

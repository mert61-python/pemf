// Author: mertaygn, cglrgrkn
/**
 * INC-E-24 (Y647, erken inceleme `E-G5-H.md` G5H-PUI-1 / E-G5H-R2 — ORTA) — Hastalar FORMUNUN metinleri profilden bağımsızdı:
 * araştırmada "Yeni Örnek Kaydı" ile açılan formun başlığı "Yeni Hasta Ekle", kutuları "Örnek adı"; zorunlu alan hatası "Lütfen Hasta Adı
 * ve Türü alanlarını doldurun." (formda öyle alan yok); kayıt bildirimi "Hasta başarıyla kaydedildi.". Ev sahibinde "Hayvan Ekle" ile
 * açılan form "Yeni Hasta Ekle" + kalıcı etiket "Hasta adı" (UX-115 ile artık hep ekranda). Kural: başlık · doldurun · kaydedildi /
 * güncellendi (+ ev sahibinde ad etiketi / yer tutucusu) profile göre; veteriner metinleri AYNEN (KARŞIT). TR + EN.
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
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { ARASTIRMA, HASTA, SAHIP, VET, ciftTikPayi, type Kip } from "./hastaEkraniAparati";
import { openPatient } from "./patientSheet";

const ACMA = {
  veterinarian: "hasta.sozluk.klinikEkran.yeniKayit",
  researcher: "hasta.sozluk.arastirma.yeniKayit",
  pet_owner: "hasta.sozluk.sahip.ekle",
} as const;

async function ekran(kip: Kip) {
  mockKip = kip;
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "success", data: [HASTA("h1", "Mia")] } : null));
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}
const metinVar = (u: Awaited<ReturnType<typeof ekran>>, m: string) => u.queryAllByText(m).length > 0;
const tostlar = () => mockToast.mock.calls.map((c) => String(c[0]));
/** Formun kaydet düğmesi: eklemede "Kaydet", düzenlemede "Güncelle" (PatientScreen `Button` etiketi). */
const kaydet = (u: Awaited<ReturnType<typeof ekran>>, duzenle = false) =>
  act(async () => { fireEvent.press(u.getByText(i18n.t(duzenle ? "guncelleme.guncelle" : "ayarlar.kaydet"))); });

beforeEach(() => {
  mockToast.mockClear();
  mockApiPost.mockClear();
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

async function ekleVeKaydet(kip: Kip, ad: string, tur: string) {
  const u = await ekran(kip);
  fireEvent.press(u.getByText(i18n.t(ACMA[kip.userMode as keyof typeof ACMA])));
  await ciftTikPayi();
  return u;
}

describe("INC-E-24 — form metinleri profile göre (TR)", () => {
  it("KRİTİK: araştırma — başlık 'Yeni Örnek Ekle', boş kayıtta 'Örnek adı ve Örnek türü', kayıtta 'Örnek başarıyla kaydedildi.'", async () => {
    const u = await ekleVeKaydet(ARASTIRMA, "P-1", "Petri");
    expect(metinVar(u, "Yeni Örnek Ekle")).toBe(true);
    expect(metinVar(u, "Yeni Hasta Ekle")).toBe(false);
    await kaydet(u);
    expect(tostlar()).toContain("Lütfen Örnek adı ve Örnek türü alanlarını doldurun.");
    fireEvent.changeText(u.getByLabelText("Örnek adı"), "P-1");
    fireEvent.press(u.getByTestId("hasta-tur-petri"));
    await ciftTikPayi();
    await kaydet(u);
    expect(tostlar()).toContain("Örnek başarıyla kaydedildi.");
    expect(tostlar().join(" ")).not.toMatch(/Hasta/);
  });

  it("KRİTİK: araştırma — düzenleme başlığı 'Örnek Bilgilerini Düzenle', bildirim 'Örnek başarıyla güncellendi.'", async () => {
    const u = await ekran(ARASTIRMA);
    await openPatient(u, "Mia");
    fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    expect(metinVar(u, "Örnek Bilgilerini Düzenle")).toBe(true);
    expect(metinVar(u, "Hasta Bilgilerini Düzenle")).toBe(false);
    fireEvent.changeText(u.getByLabelText("Örnek adı"), "Mia-2");
    await kaydet(u, true);
    expect(tostlar()).toContain("Örnek başarıyla güncellendi.");
  });

  it("KRİTİK: ev sahibi — 'Hayvan Ekle' ile açılan form 'Yeni Hayvan Ekle'; kalıcı etiket 'Hayvan adı'; bildirimler 'Hayvan'", async () => {
    const u = await ekleVeKaydet(SAHIP, "Pamuk", "Kedi");
    expect(metinVar(u, "Yeni Hayvan Ekle")).toBe(true);
    expect(metinVar(u, "Yeni Hasta Ekle")).toBe(false);
    expect(metinVar(u, "Hayvan adı")).toBe(true);
    expect(metinVar(u, "Hasta adı")).toBe(false);
    expect(u.getByLabelText("Hayvan adı").props.placeholder).toBe("Hayvan Adı (örn: Mia)");
    await kaydet(u);
    expect(tostlar()).toContain("Lütfen Hayvan Adı ve Türü alanlarını doldurun.");
    fireEvent.changeText(u.getByLabelText("Hayvan adı"), "Pamuk");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await ciftTikPayi();
    await kaydet(u);
    expect(tostlar()).toContain("Hayvan başarıyla kaydedildi.");
  });

  it("ev sahibi — düzenleme 'Hayvan Bilgilerini Düzenle' + 'Hayvan başarıyla güncellendi.'", async () => {
    const u = await ekran(SAHIP);
    await openPatient(u, "Mia");
    fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.duzenleEtiketi", { name: "Mia" })));
    expect(metinVar(u, "Hayvan Bilgilerini Düzenle")).toBe(true);
    fireEvent.changeText(u.getByLabelText("Hayvan adı"), "Mia-2");
    await kaydet(u, true);
    expect(tostlar()).toContain("Hayvan başarıyla güncellendi.");
  });

  it("KARŞIT: veteriner metinleri AYNEN — 'Yeni Hasta Ekle' · 'Hasta adı' · 'Hasta başarıyla kaydedildi.'", async () => {
    const u = await ekleVeKaydet(VET, "Mia", "Kedi");
    expect(metinVar(u, "Yeni Hasta Ekle")).toBe(true);
    expect(metinVar(u, "Hasta adı")).toBe(true);
    await kaydet(u);
    expect(tostlar()).toContain("Lütfen Hasta Adı ve Türü alanlarını doldurun.");
    fireEvent.changeText(u.getByLabelText("Hasta adı"), "Mia");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await ciftTikPayi();
    await kaydet(u);
    expect(tostlar()).toContain("Hasta başarıyla kaydedildi.");
  });
});

describe("INC-E-24 — EN", () => {
  it("araştırma 'Add New Sample' · ev sahibi 'Add New Animal' + 'Animal name' (menü 'My animals' ile aynı sözcük)", async () => {
    __bayrakTestiAyarla(true);
    await i18n.changeLanguage("en");
    const a = await ekleVeKaydet(ARASTIRMA, "P-1", "Petri");
    expect(metinVar(a, "Add New Sample")).toBe(true);
    a.unmount();
    const s = await ekleVeKaydet(SAHIP, "Pamuk", "Cat");
    expect(metinVar(s, "Add New Animal")).toBe(true);
    expect(metinVar(s, "Animal name")).toBe(true);
    expect(metinVar(s, "Patient name")).toBe(false);
  });
});

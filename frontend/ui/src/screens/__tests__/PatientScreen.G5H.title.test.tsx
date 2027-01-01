// Author: mertaygn, cglrgrkn
/**
 * R243 E:G5-H — Hastalar ekranı başlık bloğu: SHP-12 d (tek başlık; "Tüm Hastaları Sil" Seç kipinde) · UX-079 (boş listede ölü düğme yok) ·
 * SHP-13 b (düğme satırı sarar).
 * ⚠️ Beklenen metinler katalogdan (`i18n.t`) okunur; profil `useUserMode` sahtesiyle seçilir (ortak yardımcılar `patientScreenRig`).
 */
const mockApiGet = jest.fn();
let mockOnay = false;
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => mockOnay),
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
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { platformConfirm } from "@/services/apiClient";
import { profilSozlugu } from "@/utils/profileTerms";
import { HASTA, VET, ata, ciftTikPayi, stil, type Dugum, type Hasta, type Kip } from "./patientScreenRig";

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

describe("SHP-12 d · UX-079 · SHP-13 b — başlık bloğu", () => {
  it("KRİTİK SHP-12 d: ekranda İKİNCİ başlık ('Hasta Veritabanı') YOK — başlığı kabuk yazar", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    expect(u.queryByText("Hasta Veritabanı")).toBeNull();
  });

  it("KRİTİK SHP-12 d: 'Tüm Hastaları Sil' ilk düğme DEĞİL — yalnız 'Seç' kipinde (veteriner, cihaz ekranı)", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    expect(u.queryByTestId("hasta-hepsini-sil")).toBeNull();
    expect(u.queryByText(i18n.t("hasta.liste.sec"))).not.toBeNull(); // assert (getBy istisnası mutantı "ölçülemedi"ye düşürürdü)
    fireEvent.press(u.getByText(i18n.t("hasta.liste.sec")));
    expect(u.queryByTestId("hasta-hepsini-sil")).not.toBeNull();
    await ciftTikPayi();
    fireEvent.press(u.getByText(i18n.t("hasta.liste.secimiKapat")));
    expect(u.queryByTestId("hasta-hepsini-sil")).toBeNull();
  });

  it("KRİTİK (2.4.5 göz R1-4): bütün hastaları silen düğme seçim çubuğunda değil, listenin ALTINDA; sayısı seçimin değil bütün hastaların", async () => {
    const u = await ekran([HASTA("h1", "Mia"), HASTA("h2", "Duman")]);
    await act(async () => { fireEvent.press(u.getByText(i18n.t("hasta.liste.sec"))); });
    const ad = `${i18n.t("hasta.sil.tumunuSil")} (2)`;
    expect([u.queryByText(ad) !== null, u.queryByText(i18n.t("hasta.sil.tumuIpucu")) !== null]).toEqual([true, true]); // hiçbiri seçili değilken de 2
    await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("hasta.liste.secimEtiketi", { name: "Mia" }))); });
    expect([u.queryByText(i18n.t("kabuk.secim.seciliSayisi", { count: 1 })) !== null, u.queryByText(ad) !== null]).toEqual([true, true]);
    expect(within(u.getByTestId("hasta-secim-cubugu")).queryByText(ad)).toBeNull();
    const sira = JSON.stringify(u.toJSON());
    expect(sira.indexOf('"hasta-liste"')).toBeGreaterThan(0);
    expect(sira.indexOf('"hasta-hepsini-sil-satiri"')).toBeGreaterThan(sira.indexOf('"hasta-liste"'));
  });

  it("KRİTİK (Y854, 2.4.5 göz R2-11): hepsini silme onayı kaç kaydın ve kimin silineceğini yazar; sayı arama ve kapsamla değişmez", async () => {
    const u = await ekran([HASTA("h1", "Mia"), HASTA("h2", "Duman", { operator_email: "b@x.com" }), HASTA("h3", "Tekir")]);
    await act(async () => { fireEvent.changeText(u.getByLabelText(profilSozlugu({ researcher: false }).araEtiketi), "Mia"); });
    expect(["h1", "h3"].map((id) => u.queryByTestId(`hasta-kart-${id}`) !== null)).toEqual([true, false]); // ekranda yalnız biri
    await act(async () => { fireEvent.press(u.getByText(i18n.t("hasta.liste.sec"))); });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
    const govde = "Kliniğin bütün hasta kayıtları (3) KALICI olarak silinecek. Bu işlem geri alınamaz. Seansları ve analizleri silinmez, Geçmiş'te kalır.";
    expect(jest.mocked(platformConfirm).mock.calls).toEqual([[i18n.t("hasta.sil.tumuBaslik"), govde, i18n.t("hasta.sil.hepsiniSil"), { tehlikeli: true }]]);
    expect(mockApiPost).not.toHaveBeenCalled(); // onay verilmedi
  });

  it("KRİTİK (GC-3): liste açıkken başka cihazdan eklenen hasta da onaydaki sayıdadır; liste okunamazsa sorulmaz ve silinmez", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    await act(async () => { fireEvent.press(u.getByText(i18n.t("hasta.liste.sec"))); });
    liste([HASTA("h1", "Mia"), HASTA("h2", "Telefondan")]);
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
    expect(jest.mocked(platformConfirm).mock.calls.map((c) => c[1])).toEqual([i18n.t("hasta.sil.tumuGovde", { count: 2 })]);
    expect(u.queryByText(`${i18n.t("hasta.sil.tumunuSil")} (2)`)).not.toBeNull();
    await ciftTikPayi();
    let answer!: (v: unknown) => void;
    mockApiGet.mockImplementation(() => new Promise((ok) => { answer = ok; }));
    mockOnay = true;
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
    const read = mockApiGet.mock.calls.length;
    await ciftTikPayi();
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); }); // okuma sürerken ikinci basış
    expect(mockApiGet.mock.calls.length).toBe(read);
    await act(async () => { answer({ status: "error", data: [] }); });
    mockOnay = false;
    expect([jest.mocked(platformConfirm).mock.calls.length, mockApiPost.mock.calls.length, u.queryByText(i18n.t("hasta.liste.yuklenemedi")) !== null]).toEqual([1, 0, true]);
  });

  it("KRİTİK UX-079: 'Seç' kipindeyken liste BOŞALINCA (tümü silindi) 'Tüm Hastaları Sil' kalmaz", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    fireEvent.press(u.getByText(i18n.t("hasta.liste.sec")));
    expect(u.queryByTestId("hasta-hepsini-sil")).not.toBeNull();
    mockOnay = true;
    mockApiPost.mockImplementationOnce(async () => { liste([]); return { status: "success", vacuum_ok: true }; }); // silmeden sonraki okuma boş döner
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
    await act(async () => {});
    expect(mockApiPost).toHaveBeenCalledWith("/patients/delete_all", { confirm: "DELETE_ALL" }, { status: "error" });
    expect(u.getByText(i18n.t("hasta.liste.bos"))).toBeTruthy();
    expect(u.queryByTestId("hasta-hepsini-sil")).toBeNull();
    mockOnay = false;
  });

  it("KRİTİK INC-E-25 (1) SIRA: tümü silinip liste BOŞALINCA Seç kipi KAPANIR — ilk yeni kayıtta ekran seçim kipinde AÇILMAZ (SHP-12 d)", async () => {
    // E-G5H-1 / PUI-2: kip açık kalıyordu → ilk yeni hastada kartlarda onay kutusu + başlıkta "Tüm Hastaları Sil" kendiliğinden çıkıyordu.
    const u = await ekran([HASTA("h1", "Mia")]);
    fireEvent.press(u.getByText(i18n.t("hasta.liste.sec")));
    mockOnay = true;
    mockApiPost.mockImplementationOnce(async () => { liste([]); return { status: "success", vacuum_ok: true }; });
    await act(async () => { fireEvent.press(u.getByTestId("hasta-hepsini-sil")); });
    await act(async () => {});
    mockOnay = false;
    // ilk yeni kayıt (liste yeniden dolar) — kullanıcı Seç'e basmadı
    liste([HASTA("h2", "Pamuk")]);
    mockApiPost.mockImplementationOnce(async () => ({ status: "success", patient_id: "h2" }));
    fireEvent.press(u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit")));
    fireEvent.changeText(u.getByLabelText(i18n.t("hasta.form.adEtiketi")), "Pamuk");
    fireEvent.press(u.getByTestId("hasta-tur-kedi"));
    await ciftTikPayi();
    await act(async () => { fireEvent.press(u.getByText(i18n.t("ayarlar.kaydet"))); });
    await act(async () => {});
    expect(u.queryByText("Pamuk")).not.toBeNull();
    expect(u.queryByTestId("hasta-hepsini-sil")).toBeNull();
    expect(u.queryByText(i18n.t("hasta.liste.secimiKapat"))).toBeNull();
    expect(u.queryByText(i18n.t("hasta.liste.sec"))).not.toBeNull();
  });

  it("KRİTİK UX-079: boş listede 'Seç' / 'Tüm Hastaları Sil' ölü düğme YOK — ileti + tek düğme ('Yeni Hasta Kayıt')", async () => {
    const u = await ekran([]);
    expect(u.queryByText(i18n.t("hasta.liste.sec"))).toBeNull();
    expect(u.queryByTestId("hasta-hepsini-sil")).toBeNull();
    expect(u.getByText(i18n.t("hasta.liste.bos"))).toBeTruthy();
    expect(u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit"))).toBeTruthy();
  });

  it("KARŞIT UX-079: arama eşleşmesi yokken (kayıt VAR) 'Seç' kalır; yükleme hatasında ölü düğme yok", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    fireEvent.changeText(u.getByLabelText(profilSozlugu({ petOwner: false, researcher: false }).araEtiketi), "zzz");
    expect(u.getByText(i18n.t("hasta.liste.aramaBos"))).toBeTruthy();
    expect(u.queryByText(i18n.t("hasta.liste.sec"))).not.toBeNull();
    u.unmount();
    mockApiGet.mockReset();
    mockApiGet.mockImplementation(async (yol: string) => (yol === "/patients" ? { status: "error", data: [] } : null));
    const h = render(<PatientScreen />);
    await act(async () => {});
    expect(h.getByText(i18n.t("hasta.liste.yuklenemedi"))).toBeTruthy();
    expect(h.queryByText(i18n.t("hasta.liste.sec"))).toBeNull();
  });

  it("KRİTİK SHP-13 b: düğme satırı SARAR (telefon 360'ta 'Yeni Hasta Kayıt' ekran dışına taşmaz)", async () => {
    const u = await ekran([HASTA("h1", "Mia")]);
    const yeni = u.getByText(i18n.t("hasta.sozluk.klinikEkran.yeniKayit")) as unknown as Dugum;
    const satir = ata(yeni, (s) => s.flexDirection === "row" && s.gap !== undefined && s.borderWidth === undefined); // araç satırı (düğmenin kendisi değil)
    expect(satir && stil(satir).flexWrap).toBe("wrap");
  });
});

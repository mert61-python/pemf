// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz turu 2.
 * TEL 8: seans sürerken silme onayı, seanstaki hasta silinecekler arasındaysa bunu söyler (silmek seansı durdurmaz). Seans ekran açıldıktan
 * SONRA başlasa da (geç gelen veri) onay son durumu yazar.
 * TEL Y3: kayıtta yanıt gelmeyince «İşlem sırasında bir hata oluştu.» yazıyordu; kayıt yazılmış olabilir → neden + ne yapılacağı, liste yenilenir.
 * SAHTE: ağ, onay, canlı durum, oturum.
 */
const mockPost = jest.fn();
const mockConfirm = jest.fn(async (..._a: unknown[]) => false);
const mockToast = jest.fn();
let mockList: Record<string, string>[] = [];
let mockReads = 0;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string, fb: unknown) => {
    if (yol !== "/patients") return fb;
    mockReads += 1;
    return { status: "success", data: mockList };
  }),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn(), selectedPatient: null }) }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => true }));
// Dar ekranda seans sürerken hasta penceresi açılmaz (`useCloseDialogOnDrive`); tek silme o sırada yalnız yandaki sayfadan yapılır.
jest.mock("@/hooks/useSidePanel", () => ({ useSidePanel: () => true }));
let mockLive: { snapshot: Record<string, unknown> };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { PatientScreen } from "@/screens/PatientScreen";
import { ciftTikPayi, HASTA } from "./patientScreenRig";

const T = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const live = (ad: string | null, owner?: string) => ({
  snapshot: { activeTreatment: { isActive: !!ad, hastaAdi: ad }, patient: ad && owner ? { name: ad, species: "Kedi", breed: "", owner } : null },
});
const NOTE = "Mia için şu an seans sürüyor; kaydı silmek seansı durdurmaz.";
type Screen = ReturnType<typeof render>;
async function open(): Promise<Screen> {
  await ciftTikPayi(); // önceki testteki aynı satıra basış bu testinkini yutmasın
  const u = render(<PatientScreen />);
  await act(async () => {});
  return u;
}
const WAYS: [string, (u: Screen) => Promise<void>][] = [
  ["tek", async (u) => { await press(u.getByTestId("hasta-kart-mia")); await press(u.getByTestId("hasta-sayfasi-sil")); }],
  ["seçilenler", async (u) => { await press(u.getByText(T("hasta.liste.sec"))); await press(u.getByTestId("hasta-secim-mia")); await press(u.getByTestId("hasta-secim-cubugu-sil")); }],
  ["hepsi", async (u) => { await press(u.getByText(T("hasta.liste.sec"))); await press(u.getByTestId("hasta-hepsini-sil")); }],
];
const body = () => String(mockConfirm.mock.calls.at(-1)![1]);

beforeEach(() => {
  jest.clearAllMocks();
  mockReads = 0;
  mockList = [HASTA("mia", "Mia"), HASTA("boncuk", "Boncuk", { owner: "Ali" })];
  mockLive = live(null);
});

describe("TEL 8 — seans sürerken silme onayı", () => {
  it.each(WAYS)("KRİTİK SIRA (%s): seans ekran açıkken başladı → onay seanstaki hastayı söyler; vazgeçilince silinmez", async (_ad, sil) => {
    const u = await open();
    mockLive = live("Mia", "Ayşe");
    u.rerender(<PatientScreen />);
    await act(async () => {});
    await sil(u);
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(body().endsWith(` ${NOTE}`)).toBe(true);
    expect(mockPost).not.toHaveBeenCalled();
  });
  it.each([
    ["seans yok", () => live(null)],
    ["bitmiş seansın hastası hâlâ özette", () => ({ snapshot: { activeTreatment: { isActive: false, hastaAdi: null }, patient: { name: "Mia", owner: "Ayşe" } } })],
    ["adı bilinmeyen seans", () => ({ snapshot: { activeTreatment: { isActive: true, hastaAdi: null }, patient: null } })],
    ["başka hasta", () => live("Boncuk", "Ali")],
    ["aynı adlı, başka sahibin hayvanı", () => live("Mia", "Veli")],
  ])("KARŞIT (%s): not yazmaz", async (_ad, durum) => {
    mockLive = durum();
    const u = await open();
    await WAYS[0][1](u);
    expect(body()).not.toContain("seans sürüyor");
  });
  it("EN metni", () => {
    expect(i18n.getResource("en", "translation", "hasta.sil.seansSuruyor")).toBe("A session is running for {{ad}} right now; deleting the record does not stop it.");
  });
});

describe("TEL Y3 — kayıtta yanıt yok", () => {
  async function save(answer: (fb: unknown, o: { onHttpError: (s: number, d?: string) => void; onTimeout?: () => void }) => unknown) {
    const u = await open();
    await press(u.getByTestId("hasta-kart-mia"));
    await press(u.getByTestId("hasta-sayfasi-duzenle"));
    await act(async () => void fireEvent.changeText(u.getByLabelText(T("hasta.form.kiloEtiketi")), "5"));
    mockReads = 0;
    mockPost.mockImplementationOnce(async (_y: string, _g: unknown, fb: unknown, o: never) => answer(fb, o));
    await press(u.getByText(T("guncelleme.guncelle")));
    return u;
  }
  it("KRİTİK: yanıt gelmedi → kaydın yazılmış olabileceği ve ne yapılacağı yazar, liste yeniden okunur, form açık kalır; zaman aşımının kendi kutusu çıkmaz", async () => {
    const u = await save((fb, o) => { o.onTimeout!(); return fb; });
    expect(mockToast.mock.calls).toEqual([["Cihazdan yanıt gelmedi; kayıt yazılmış olabilir. Önce listeye bakın, orada yoksa yeniden kaydedin.", "error"]]);
    expect(mockReads).toBe(1);
    expect(u.getByLabelText(T("hasta.form.kiloEtiketi")).props.value).toBe("5");
  });
  it.each([
    ["sunucu nedensiz reddetti", (fb: unknown, o: { onHttpError: (s: number, d?: string) => void }) => { o.onHttpError(500); return fb; }],
    ["sunucu «yazılamadı» dedi (200)", () => ({ status: "error" })],
  ])("KARŞIT (%s): kesin başarısız → «Kaydedilemedi», liste okunmaz", async (_ad, answer) => {
    await save(answer);
    expect(mockToast.mock.calls).toEqual([["Kaydedilemedi. Yazdıklarınız formda duruyor, yeniden deneyin.", "error"]]);
    expect(mockReads).toBe(0);
  });
});

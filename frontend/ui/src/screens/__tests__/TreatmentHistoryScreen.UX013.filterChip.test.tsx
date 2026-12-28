// Author: mertaygn, cglrgrkn
/**
 * R243 D:G5b-4b — UX-013 (Y562): Seans Geçmişi açılınca arama kutusuna son seçilen hastanın adı KENDİLİĞİNDEN yazılıyordu (13 seanstan 3'ü).
 * Artık: menüden açılan Geçmiş süzgeçsiz (seçili hasta olsa da); bilerek istenen süzgeç (hasta sayfası) GÖRÜNÜR çip "Hasta: Boncuk ✕",
 * dışa aktarma da o kapsamla (tam döküm DEĞİL), ✕ süzgeci kaldırır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ selectedPatient: { id: "h1", name: "Boncuk" }, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockKimlik = "a@x.com";
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: mockKimlik, operators: [], kimlikDbOkunamiyor: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null }) }));
const mockIndir = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a) }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => false }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));

import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Text, View } from "react-native";
import i18n from "i18next";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { gecmisHastaSuzgeciIste } from "@/utils/pastPatientFilter";
import { profilSozlugu } from "@/utils/profileTerms";
import { csvIndir } from "./historyScreenRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const SEANS = (id: number, ad: string, ek: Record<string, unknown> = {}) => ({
  id, patient_name: ad, session_date: "2026-12-21", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com",
  treatment_mode: "Manuel", duration_minutes: 5, frequency_hz: 10, patient_notes: "", patient_uuid: null, treatment_duration: null, ...ek,
});
const UCLU = [SEANS(1, "Boncuk"), SEANS(2, "Pamuk"), SEANS(3, "boncuk")];
async function ekran(liste: unknown[] = UCLU) {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: 3 } : liste));
  const u = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  await act(async () => {});
  return u;
}
const BONCUK = { id: "h1", ad: "Boncuk", adTek: true, kapsam: "mine" as const };
beforeEach(() => { mockKimlik = "a@x.com"; mockIndir.mockClear(); });
const ara = () => profilSozlugu({ researcher: false }).gecmisAraYer;

describe("UX-013 — Geçmiş arama kutusu kendiliğinden dolmaz; bilinçli süzgeç çip", () => {
  it("KRİTİK: seçili hasta (Kontrol) olsa da arama BOŞ, tüm seanslar görünür, çip YOK", async () => {
    const u = await ekran();
    expect(u.getByPlaceholderText(ara()).props.value).toBe("");
    expect(u.queryByText("Pamuk")).not.toBeNull();
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
  });

  it("KRİTİK: hasta sayfasından istenen süzgeç GÖRÜNÜR çip; yalnız o hastanın seansları (harf duyarsız); Excel o kapsamla; ✕ kaldırır", async () => {
    gecmisHastaSuzgeciIste(BONCUK);
    const u = await ekran();
    expect(u.queryByText(T("seans.gecmis.hastaSuzgeci", { tur: profilSozlugu({ researcher: false }).tekilKisa, ad: "Boncuk" }))).not.toBeNull();
    expect(u.queryByText("Pamuk")).toBeNull();
    expect(u.queryAllByText(/^boncuk$/i)).toHaveLength(2);
    expect(u.getByPlaceholderText(ara()).props.value).toBe("");
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-suzgec")); }); // dar düzende kapsam, süzgeç menüsündedir
    await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: "klinik" }))); });
    await csvIndir(u);
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_csv\?session_ids=1,3$/); // süzgeçli kapsam: tam döküm DEĞİL
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-hasta-suzgeci")); });
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
    expect(u.queryByText("Pamuk")).not.toBeNull();
  });

  it("KARŞIT: istek tek kullanımlık — sonraki açılış süzgeçsiz", async () => {
    gecmisHastaSuzgeciIste(BONCUK);
    (await ekran()).unmount();
    const u = await ekran();
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
    expect(u.queryByText("Pamuk")).not.toBeNull();
  });
});

describe("INC-D-69 — hasta çipi KİMLİKLE süzer, kapsamı taşır, 'bulunamadı' yanıltmaz", () => {
  const IKI_BONCUK = [
    SEANS(1, "Boncuk", { patient_uuid: "h1" }), SEANS(2, "Boncuk", { patient_uuid: "h2" }), SEANS(3, "Boncuk"),
    SEANS(4, "Boncuk", { patient_uuid: "h1", operator_email: "b@x.com" }),
  ];

  it("KRİTİK (1): iki Boncuk'tan yalnız süzülenin seansları; Excel de öyle; kimliksiz eski kayıt sayısıyla söylenir", async () => {
    gecmisHastaSuzgeciIste({ ...BONCUK, adTek: false });
    const u = await ekran(IKI_BONCUK);
    expect(u.queryAllByText("Boncuk")).toHaveLength(1);
    expect(u.queryByTestId("gecmis-ad-belirsiz")?.props.children).toBe(T("hasta.sayfa.adBelirsiz", { count: 1 }));
    await csvIndir(u);
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_csv\?session_ids=1$/);
    await act(async () => { fireEvent.press(u.getByTestId("gecmis-hasta-suzgeci")); }); // çip kalkınca not da kalkar
    expect(u.queryByTestId("gecmis-ad-belirsiz")).toBeNull();
  });

  it("KRİTİK (INC-B-45 (1)): süzgeçte silinmiş yinelenen kartın seansı listeye / Excel'e girmez, SAYISI söylenir", async () => {
    gecmisHastaSuzgeciIste({ ...BONCUK, kayitliKimlikler: ["h1", "h9"] });
    const u = await ekran(IKI_BONCUK); // h2 artık kayıtlı değil; 3 kimliksiz (ad tek → hastanın)
    expect(u.queryAllByText("Boncuk")).toHaveLength(2);
    expect(u.queryByTestId("gecmis-ad-belirsiz")?.props.children).toBe(T("hasta.sayfa.adBelirsiz", { count: 1 }));
    await csvIndir(u);
    expect(String(mockIndir.mock.calls[0][0])).toMatch(/export_csv\?session_ids=1,3$/);
  });

  // INC-B-45 (2) (R4a-18 MET-3): ileti ne yapılacağını söyler; menü / sekme adları katalogdan (yeniden adlandırılırsa kırmızı).
  it.each(["tr", "en"] as const)("KRİTİK (INC-B-45 (2), %s): 'gösterilmedi' iletisi nereden görüleceğini söyler — Geçmiş › Seanslar, süzgeç ✕", (lng) => {
    const yer = `${T("kabuk.menu.gecmis", { lng })} › ${T("kabuk.gecmis.seanslar", { lng })}`;
    for (const count of [1, 3]) {
      const m = T("hasta.sayfa.adBelirsiz", { count, lng });
      expect([count, m.includes(yer), m.includes("✕"), m.includes(String(count))]).toEqual([count, true, true, true]);
    }
  });

  it("KRİTİK (5): hasta sayfası 'Tüm Klinik'teyse Geçmiş de öyle açılır — görülen seans kaybolmaz", async () => {
    gecmisHastaSuzgeciIste({ ...BONCUK, kapsam: "all" });
    const u = await ekran(IKI_BONCUK);
    expect(u.queryAllByText("Boncuk")).toHaveLength(3); // 1 + 4 (başka hekimin) + adı tek sayılan kimliksiz 3
  });

  it("KRİTİK (3): yüklenmemiş sayfa varken 'bulunamadı' DEĞİL 'daha eski kayıtlarda olabilir'; sayfa dolu değilse süzgeç iletisi", async () => {
    gecmisHastaSuzgeciIste(BONCUK);
    const kalabalik = Array.from({ length: 600 }, (_, i) => SEANS(700 - i, "Pamuk")); // `patient_uuid` tanımayan eski sunucu: hastanınkiler ayıklanmadı
    mockApiGet.mockReset().mockImplementation(async (yol: string) =>
      yol === "/history/statistics" ? { total_sessions: 600 } : kalabalik.slice(0, Number(/limit=(\d+)/.exec(yol)?.[1])));
    const u = render(<TreatmentHistoryScreen />);
    await act(async () => {});
    expect(u.queryByText(T("seans.gecmis.eslesmeYok"))).not.toBeNull();
    expect(u.queryByText(T("seans.gecmis.kayitYok"))).toBeNull();
    u.unmount();
    gecmisHastaSuzgeciIste(BONCUK);
    const v = await ekran([SEANS(2, "Pamuk")]);
    expect(v.queryByText(T("seans.gecmis.suzgecBos"))).not.toBeNull();
    fireEvent.changeText(v.getByPlaceholderText(ara()), "zzz");
    expect(v.queryByText(T("hasta.liste.aramaBos"))).not.toBeNull();
  });

  it("KRİTİK (2 · Y103): kimlik düşünce hasta adını taşıyan çip de kalkar", async () => {
    gecmisHastaSuzgeciIste(BONCUK);
    const u = await ekran();
    mockKimlik = "";
    await act(async () => { u.rerender(<TreatmentHistoryScreen />); });
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
    expect(u.queryByText(/Boncuk/i)).toBeNull();
  });
});

describe("INC-D-73 (3) + (4) — çip önceki hekimle kalkar; istek yarım kalan çizimde kaybolmaz", () => {
  it("KRİTİK SIRA (3): operatör DOĞRUDAN değişince (arada kimliksiz an yok) önceki hekimin hasta çipi kalkar", async () => {
    gecmisHastaSuzgeciIste(BONCUK);
    const u = await ekran();
    await act(async () => { u.rerender(<TreatmentHistoryScreen />); }); // aynı kimlikle yeniden çizim çipi KALDIRMAZ
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).not.toBeNull();
    mockKimlik = "b@x.com";
    await act(async () => { u.rerender(<TreatmentHistoryScreen />); });
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
  });

  it("KRİTİK SIRA (4): ilk çizim ATILIP yinelenirse (yanındaki parça geç yüklendi) çip ve kapsamı YİNE gelir; sonraki açılış süzgeçsiz", async () => {
    let yuklendi: () => void = () => {};
    let hazir = false;
    const bekleyen = new Promise<void>((c) => { yuklendi = () => { hazir = true; c(); }; });
    const GecYuklenen = () => { if (!hazir) throw bekleyen; return null; }; // tembel parça: ilk çizimi askıya alır
    mockApiGet.mockReset();
    mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? { total_sessions: 3 } : UCLU));
    gecmisHastaSuzgeciIste(BONCUK);
    const u = render(
      <View><React.Suspense fallback={<Text testID="bekle">…</Text>}><TreatmentHistoryScreen /><GecYuklenen /></React.Suspense></View>,
    );
    expect(u.queryByTestId("bekle")).not.toBeNull(); // ilk çizim atıldı
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
    await act(async () => { yuklendi(); await bekleyen; });
    expect(u.queryByTestId("gecmis-hasta-suzgeci")).not.toBeNull();
    expect(u.queryByText("Pamuk")).toBeNull();
    u.unmount();
    expect((await ekran()).queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
  });
});

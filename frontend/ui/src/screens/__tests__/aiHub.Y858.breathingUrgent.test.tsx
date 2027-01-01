// Author: mertaygn, cglrgrkn
/**
 * Y858 (2.4.5 göz G2-1): hayvan sahibi solunum güçlüğü seçince sonuç «nezleye benzeyen … belirtiler sürüyorsa muayene önerilir» diyordu; kedide
 * solunum güçlüğü acildir. KURAL: uyarı belirti seçilir seçilmez yazar (değerlendirmeden, sunucudan ve sonuçtan bağımsız), sonuç varken sonucun
 * üstünde de durur ve altındaki cümle beklemeyi önermez. Veteriner ve araştırmada hiçbir şey değişmez; model, olasılık ve istek aynı.
 * Aynı ekranda PC 5 / TEL 9: seçili hayvan kedi değilse hayvan sahibine de söylenir.
 */
let mockMode: "veterinarian" | "pet_owner" = "pet_owner";
let mockNo = 0;
let mockSpecies: string | undefined;
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiPost: (...a: unknown[]) => mockApiPost(...a), apiGet: jest.fn(async () => null), platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: `y858-${mockNo}`, name: "Duman", species: mockSpecies } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: false, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({ useAudioRecorder: () => ({ uri: null }), RecordingPresets: { HIGH_QUALITY: {} } }));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" } }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-file-system/legacy", () => ({}));

import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { ScrollToProvider } from "@/context/ScrollToContext";
import { AiHubScreen } from "@/screens/AiHubScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const URGENT = { tr: "Solunum güçlüğü acil olabilir. Beklemeden bir veterinere götürün.", en: "Breathing difficulty can be an emergency. Take your animal to a veterinarian without waiting." };
const scrolls = jest.fn();
type U = ReturnType<typeof render>;
type Reply = "yanit yok" | { disease: string; probability: number }[];

const open = async (mode: typeof mockMode = "pet_owner", reply: Reply = "yanit yok", species?: string): Promise<U> => {
  mockMode = mode;
  mockNo += 1;
  mockSpecies = species;
  mockApiPost.mockImplementation(async (path: string, _b: unknown, fallback: unknown) =>
    (path === "/ai/disease" && reply !== "yanit yok" ? { status: "success", results: reply } : fallback));
  const u = render(<ScrollToProvider value={scrolls}><AiHubScreen /></ScrollToProvider>);
  await act(async () => {});
  await act(async () => { fireEvent.press(mode === "pet_owner" ? u.getByTestId("pet-belirti-baslik") : u.getByLabelText(T("ai.modul.hastalik.ad"))); });
  scrolls.mockClear();
  return u;
};
const pick = (u: U, sign: string) => act(async () => { fireEvent.press(u.getByLabelText(T(`ai.hastalik.semptom.${sign}`))); });
const evaluate = (u: U) => act(async () => { fireEvent.press(u.getByText(T("ai.hastalik.teshisiBaslat"))); });
const warning = (u: U) => u.queryByTestId("hastalik-acil-solunum");
const COLD = [{ disease: "Upper Respiratory Infection", probability: 0.93 }, { disease: "Asthma", probability: 0.04 }];

beforeEach(() => { mockApiPost.mockReset(); scrolls.mockReset(); });
afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it.each(["tr", "en"] as const)("KRİTİK (%s): belirti seçilir seçilmez, değerlendirmeden önce uyarı yazar; bırakılınca kalkar", async (lang) => {
  await act(async () => { await i18n.changeLanguage(lang); });
  const u = await open();
  await pick(u, "oksuruk");
  expect(warning(u)).toBeNull();
  await pick(u, "solunumGuclugu");
  expect(within(warning(u)!).getByText(URGENT[lang])).toBeTruthy();
  expect(warning(u)!.props).toMatchObject({ accessibilityRole: "alert", accessibilityLiveRegion: "assertive" });
  expect(scrolls.mock.calls).toEqual([[expect.anything(), { ifHidden: true }]]); // ekranın altında kalıyorsa sayfa ona gider, bir kez
  await pick(u, "kusma");
  expect(scrolls).toHaveBeenCalledTimes(1);
  await pick(u, "solunumGuclugu");
  expect(warning(u)).toBeNull();
  expect(mockApiPost).not.toHaveBeenCalled();
});

it("KRİTİK: sunucuya ulaşılamazsa ve değerlendirme hata verirse uyarı durur", async () => {
  const u = await open();
  await pick(u, "solunumGuclugu");
  await evaluate(u); // tek belirti: eksik girdi
  expect(warning(u)).not.toBeNull();
  await pick(u, "oksuruk");
  laterPress();
  await evaluate(u);
  expect(mockApiPost).toHaveBeenCalledWith("/ai/disease", expect.anything(), expect.anything(), expect.anything());
  expect(u.queryByTestId("analiz-hata-kutusu")).not.toBeNull();
  expect(warning(u)).not.toBeNull();
  expect(u.queryByTestId("hastalik-sonuc-acil")).toBeNull(); // sonuç yok
});

it.each([["güçlü", COLD], ["düşük güven", [{ disease: "Asthma", probability: 0.4 }]], ["eşleşme yok", []]] as [string, Reply][])(
  "KRİTİK (%s sonuç): uyarı sonucun ÜSTÜNDE; ekranda beklemeyi öneren cümle yok", async (_ad, reply) => {
    const u = await open("pet_owner", reply);
    await pick(u, "solunumGuclugu");
    await pick(u, "burunAkintisi");
    await evaluate(u);
    const order = u.root.findAll((n: { type: unknown; props: { testID?: string } }) => typeof n.type === "string" && ["hastalik-sonuc-acil", "ai-sonuc"].includes(String(n.props.testID))).map((n: { props: { testID: string } }) => n.props.testID);
    expect(order).toEqual(["hastalik-sonuc-acil", "ai-sonuc"]);
    expect(within(u.getByTestId("hastalik-sonuc-acil")).getByText(URGENT.tr)).toBeTruthy();
    expect(u.queryByText(/sürüyorsa/)).toBeNull();
    expect(u.queryAllByText(/muayenesi gerekir|muayenesiyle netleştirmek gerekir/).length).toBeGreaterThan(0);
    // Sonuç o belirtiye dayanıyor: belirti sonradan bırakılsa da üstündeki uyarı kalır.
    await pick(u, "solunumGuclugu");
    expect(warning(u)).toBeNull();
    expect(u.queryByTestId("hastalik-sonuc-acil")).not.toBeNull();
  });

it("KARŞIT: bu belirti yokken sonuç ekranı aynı", async () => {
  const u = await open("pet_owner", COLD);
  await pick(u, "burunAkintisi");
  await pick(u, "hapsirma");
  await evaluate(u);
  expect(u.queryByTestId("hastalik-sonuc-acil")).toBeNull();
  expect(u.queryByText(/belirtiler sürüyorsa veteriner hekim muayenesi önerilir/)).not.toBeNull();
});

it("KARŞIT: veterinerde uyarı yok; model aynı belirtileri aynı sırayla alır", async () => {
  const bodies: unknown[] = [];
  for (const mode of ["veterinarian", "pet_owner"] as const) {
    const u = await open(mode, COLD);
    await pick(u, "solunumGuclugu");
    await pick(u, "oksuruk");
    expect(warning(u) !== null).toBe(mode === "pet_owner");
    await evaluate(u);
    expect(u.queryByTestId("hastalik-sonuc-acil") !== null).toBe(mode === "pet_owner");
    bodies.push(mockApiPost.mock.calls.find((c) => c[0] === "/ai/disease")![1]);
    mockApiPost.mockClear();
    u.unmount();
  }
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[0]).toMatchObject({ symptom_indices: [5, 4] });
});

it("KRİTİK (göz T3-7): değerlendirme sürerken başka sayfaya geçilirse sonuç kaybolmaz, Geçmiş'e başladığı hayvana yazılır", async () => {
  const u = await open();
  let answer: (v: unknown) => void = () => {};
  mockApiPost.mockImplementation((path: string) => (path === "/ai/disease" ? new Promise((done) => { answer = done; }) : Promise.resolve({ status: "success", id: 7 })));
  await pick(u, "solunumGuclugu");
  await pick(u, "oksuruk");
  await evaluate(u);
  const saved = () => mockApiPost.mock.calls.filter((c) => c[0] === "/ai/log").map((c) => c[1]);
  expect(saved()).toEqual([]);
  u.unmount(); // Geçmiş'e geçildi
  await act(async () => { answer({ status: "success", results: COLD }); });
  expect(saved()).toEqual([expect.objectContaining({ module_id: "disease", patient_name: "Duman", patient_id: `y858-${mockNo}` })]);
});

describe("PC 5 · TEL 9: seçili hayvan kedi değilse hayvan sahibine de söylenir", () => {
  it.each([["Köpek", "Köpek"], ["Dog", "Köpek"], ["Tavşan", "Tavşan"]])("KRİTİK: %s → üç soruda da yazar, analiz açık kalır", async (species, shown) => {
    const u = await open("pet_owner", "yanit yok", species);
    for (const part of ["yuz", "ses", "belirti"]) {
      await act(async () => { fireEvent.press(u.getByTestId(`pet-${part}-baslik`)); });
      expect(within(u.getByTestId("pet-baska-tur")).getByText(`Bu analiz kediler için hazırlandı. Duman (${shown}) için sonucu geçerli saymayın.`)).toBeTruthy();
      expect(u.queryByTestId(`pet-bolum-${part}`)).not.toBeNull();
    }
  });

  it.each([["Kedi"], ["Cat"], [undefined], [" "]])("KARŞIT: %s → uyarı yok", async (species) => {
    expect((await open("pet_owner", "yanit yok", species)).queryByTestId("pet-baska-tur")).toBeNull();
  });
});

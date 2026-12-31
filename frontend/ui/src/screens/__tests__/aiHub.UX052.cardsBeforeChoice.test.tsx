// Author: mertaygn, cglrgrkn
/**
 * UX-052 AiHub kolu (INC-B-36, K-G5b2-11): ev sahibi hayvan seçmeden de üç kartı (yüz · ses · belirti) görür; seçim kartın İÇİNDE.
 * ÖLÇÜLEN: hayvan seçili değilken ekranda yalnız "Hayvanınızı seçin" kartı vardı — uygulamanın ne yaptığı görünmüyordu.
 * Hasta kapısı AYNEN: seçimden önce kamera / kayıt / analiz düğmesi yok, analiz isteği gitmez. GERÇEK: AiHubScreen, PatientGate, seçici.
 */
let mockKip: "pet_owner" | "veterinarian" = "pet_owner";
let mockSecili: { id: string; name: string } = { id: "", name: "" };
const mockAboneler = new Set<() => void>();
const mockGit = jest.fn();
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner", isExpert: mockKip === "veterinarian", isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "ev@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "ev@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "ev@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => {
  const R = require("react");
  return {
    useAppNav: () => {
      const [, yenile] = R.useState(0);
      R.useEffect(() => {
        const abone = () => yenile((n: number) => n + 1);
        mockAboneler.add(abone);
        return () => { mockAboneler.delete(abone); };
      }, []);
      return {
        navigateTo: mockGit, setAiProModeli: jest.fn(), selectedPatient: mockSecili,
        setSelectedPatient: (h: { id: string; name: string }) => { mockSecili = h; mockAboneler.forEach((f) => f()); },
      };
    },
  };
});
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn() }));

import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { isModuleOpen } from "./aiHubNavigation";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const HAYVANLAR = [
  { id: "h1", name: "Pamuk", species: "Kedi", operator_email: "ev@x.com" },
  { id: "h2", name: "Mia", species: "Kedi", operator_email: "ev@x.com" },
];
let istekler: { yol: string; yontem: string }[] = [];

beforeEach(() => {
  mockKip = "pet_owner";
  mockSecili = { id: "", name: "" };
  mockGit.mockClear();
  istekler = [];
  global.fetch = jest.fn(async (url: unknown, init: { method?: string } = {}) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "");
    istekler.push({ yol, yontem: init.method || "GET" });
    const veri = yol.startsWith("/patients") ? { data: HAYVANLAR } : { status: "success", data: [] };
    return { ok: true, status: 200, json: async () => veri, text: async () => JSON.stringify(veri), headers: { get: () => "application/json" } };
  }) as unknown as typeof fetch;
});

async function ciz() {
  const u = render(<ToastProvider><AiHubScreen /></ToastProvider>);
  await act(async () => { await Promise.resolve(); });
  return u;
}
const bas = async (dugme: Parameters<typeof fireEvent.press>[0]) => { await act(async () => { fireEvent.press(dugme); }); };
const KARTLAR = [
  ["yuz", "ai.hayvanSahibi.yuzBaslik", "ai.tanitim.yuz.aciklama"],
  ["ses", "ai.tanitim.ses.baslik", "ai.tanitim.ses.aciklama"],
  ["belirti", "ai.tanitim.belirti.baslik", "ai.tanitim.belirti.aciklama"],
] as const;

it("KRİTİK: hayvan seçilmeden üç kart görünür; kapı AYNEN — analiz düğmesi yok, analiz isteği gitmez", async () => {
  const u = await ciz();
  for (const [id, baslik, aciklama] of KARTLAR) {
    const kart = u.queryByTestId(`tanitim-${id}`);
    expect(kart).not.toBeNull();
    expect(within(kart!).queryByText(T(baslik))).not.toBeNull();
    expect(within(kart!).queryByText(T(aciklama))).not.toBeNull();
    await bas(within(kart!).getByLabelText(T(baslik)));
  }
  expect(u.queryByTestId("pet-kamera")).toBeNull();
  expect(u.queryByTestId("pet-galeri")).toBeNull();
  expect(istekler.filter((i) => i.yontem !== "GET")).toHaveLength(0);
});

it.each(KARTLAR)("KRİTİK: %s kartına dokununca seçim O KARTIN içinde açılır; seçince değerlendirme ekranı gelir", async (id, baslik) => {
  const u = await ciz();
  const kart = () => u.getByTestId(`tanitim-${id}`);
  expect(within(kart()).queryByText("Mia")).toBeNull();
  expect(within(kart()).getByLabelText(T(baslik)).props.accessibilityState).toEqual({ expanded: false });
  await bas(within(kart()).getByLabelText(T(baslik)));
  expect(within(kart()).getByLabelText(T(baslik)).props.accessibilityState).toEqual({ expanded: true });
  for (const [diger] of KARTLAR.filter((k) => k[0] !== id)) expect(within(u.getByTestId(`tanitim-${diger}`)).queryByText("Mia")).toBeNull();
  await bas(within(kart()).getByLabelText(T("hasta.kapi.secEtiketi", { name: "Mia" })));
  expect(mockSecili).toEqual({ id: "h2", name: "Mia", species: "Kedi" }); // BG2: kart sahibiyle / türüyle taşınır
  expect(u.queryByTestId("ev-sahibi-tanitim")).toBeNull();
  expect(u.getByTestId("pet-baslik").props.accessibilityLabel).toBe(T("ai.hayvanSahibi.nasil", { ad: "Mia" }));
  expect(u.queryByTestId(`pet-bolum-${id}`)).not.toBeNull();
});

describe("DA-18 (INC-B-43 PLT-4) — değerlendirme dokunulan kartın bölümüyle başlar", () => {
  type U = Awaited<ReturnType<typeof ciz>>;
  const TUMU = ["yuz", "ses", "belirti"];
  /** Açık bölüm: gövdesi çizilen TEK bölüm; seçili soru da odur. */
  const acikBolum = (u: U) => {
    const cizilen = u.getAllByTestId(/^pet-bolum-/).map((x) => String(x.props.testID).replace("pet-bolum-", ""));
    expect(cizilen).toHaveLength(1);
    expect(TUMU.filter((b) => u.getByTestId(`pet-${b}-baslik`).props.accessibilityState.selected)).toEqual(cizilen);
    return cizilen[0];
  };
  const kartla = async (u: U, id: string, baslik: string, ad = "Mia") => {
    const kart = () => u.getByTestId(`tanitim-${id}`);
    await bas(within(kart()).getByLabelText(T(baslik)));
    await bas(within(kart()).getByLabelText(T("hasta.kapi.secEtiketi", { name: ad })));
  };
  const hayvan = async (h: { id: string; name: string }) => { mockSecili = h; await act(async () => { mockAboneler.forEach((f) => f()); }); };

  it.each(KARTLAR)("KRİTİK: %s → o bölüm açık; ötekiler bir dokunuş uzakta", async (id, baslik) => {
    const u = await ciz();
    await kartla(u, id, baslik);
    expect(acikBolum(u)).toBe(id);
    for (const diger of TUMU) {
      await bas(u.getByTestId(`pet-${diger}-baslik`));
      expect(acikBolum(u)).toBe(diger);
    }
    await hayvan({ id: "", name: "" });
  });

  it("KRİTİK SIRA: ekrandan çıkıp dönünce açık bölüm DEĞİŞMEZ; başka hayvan seçilince yine yüzle başlar", async () => {
    const u = await ciz();
    await kartla(u, "ses", KARTLAR[1][1]);
    u.unmount();
    const v = await ciz();
    expect(acikBolum(v)).toBe("ses");
    await hayvan({ id: "h1", name: "Pamuk" });
    expect(acikBolum(v)).toBe("yuz");
    await hayvan({ id: "", name: "" });
  });

  it("KARŞIT: kart açılıp KAPATILDIYSA hayvan kapıdan seçilince yüzle başlar", async () => {
    const u = await ciz();
    const kart = () => u.getByTestId("tanitim-ses");
    await bas(within(kart()).getByLabelText(T(KARTLAR[1][1])));
    await bas(within(kart()).getByLabelText(T("ortak.kapat")));
    await hayvan({ id: "h2", name: "Mia" });
    expect(acikBolum(u)).toBe("yuz");
  });
});

it("aynı anda tek kart açık; ikinci dokunuş ya da Kapat kapatır", async () => {
  const u = await ciz();
  const dugme = (id: string, baslik: string) => within(u.getByTestId(`tanitim-${id}`)).getByLabelText(T(baslik));
  await bas(dugme("yuz", KARTLAR[0][1]));
  await bas(dugme("ses", KARTLAR[1][1]));
  expect(within(u.getByTestId("tanitim-yuz")).queryByText("Mia")).toBeNull();
  expect(within(u.getByTestId("tanitim-ses")).queryByText("Mia")).not.toBeNull();
  await bas(dugme("ses", KARTLAR[1][1]));
  expect(u.queryByText("Mia")).toBeNull();
  await bas(dugme("belirti", KARTLAR[2][1]));
  await bas(within(u.getByTestId("tanitim-belirti")).getByLabelText(T("ortak.kapat")));
  expect(u.queryByText("Mia")).toBeNull();
});

describe("hekim: modül kartları hayvan seçilmeden de görünür; dokununca önce hayvan seçilir", () => {
  const TERMAL = T("ai.modul.termal.ad");
  const sec = (ad: string) => T("hasta.kapi.secEtiketi", { name: ad });

  it("KRİTİK: seçici listenin yerine gelir, modül AÇILMAZ, istek gitmez; Kapat listeye döndürür", async () => {
    mockKip = "veterinarian";
    const u = await ciz();
    await bas(u.getByLabelText(TERMAL));
    expect(isModuleOpen(u, TERMAL)).toBe(false);
    expect(u.queryByLabelText(TERMAL)).toBeNull();
    expect(u.queryAllByLabelText(sec("Mia")).length).toBeGreaterThan(0);
    await bas(u.getByLabelText(T("ortak.kapat")));
    expect(u.queryByLabelText(TERMAL)).not.toBeNull();
    expect(istekler.filter((i) => i.yontem !== "GET")).toHaveLength(0);
  });

  it("KRİTİK: hayvan seçilince dokunulan modül açılır; seçim kalkınca listeye dönülür", async () => {
    mockKip = "veterinarian";
    const u = await ciz();
    await bas(u.getByLabelText(TERMAL));
    const secenekler = u.getAllByLabelText(sec("Mia"));
    await bas(secenekler[secenekler.length - 1]);
    expect(mockSecili).toEqual({ id: "h2", name: "Mia", species: "Kedi" });
    expect(isModuleOpen(u, TERMAL)).toBe(true);
    mockSecili = { id: "", name: "" };
    await act(async () => { mockAboneler.forEach((f) => f()); });
    expect(isModuleOpen(u, TERMAL)).toBe(false);
    expect(u.queryByLabelText(TERMAL)).not.toBeNull();
  });
});

it("KARŞIT: hayvan seçiliyken ve klinik profilinde tanıtım kartları YOK", async () => {
  mockSecili = { id: "h1", name: "Pamuk" };
  const u = await ciz();
  expect(u.queryByTestId("ev-sahibi-tanitim")).toBeNull();
  u.unmount();
  mockSecili = { id: "", name: "" };
  mockKip = "veterinarian";
  const v = await ciz();
  expect(v.queryByTestId("ev-sahibi-tanitim")).toBeNull();
});

describe("YE-5: hayvan listesi bir kez çizilir", () => {
  const lists = (u: Awaited<ReturnType<typeof ciz>>) => u.queryAllByLabelText(T("hasta.kapi.secEtiketi", { name: "Mia" })).length;

  it.each([
    ["pet_owner", (u: Awaited<ReturnType<typeof ciz>>) => within(u.getByTestId("tanitim-yuz")).getByLabelText(T("ai.hayvanSahibi.yuzBaslik")), "hasta.sozluk.sahip.secKisa"],
    ["veterinarian", (u: Awaited<ReturnType<typeof ciz>>) => u.getAllByLabelText(/^Hastalık/)[0], "hasta.sozluk.klinik.secKisa"],
  ] as const)("KRİTİK: %s — kapının listesi açıkken modüle basınca ve modül açıkken tek liste; kapının «seçin» düğmesi yok, kapanınca döner", async (profile, module, choose) => {
    mockKip = profile;
    const u = await ciz();
    const gate = () => u.queryAllByText(T(choose)).length;
    const before = gate();
    await bas(u.getByLabelText(T(choose)));
    expect(lists(u)).toBe(1);
    await bas(module(u));
    expect([lists(u), u.queryAllByLabelText(T(choose)).length]).toEqual([1, 0]);
    await bas(u.getAllByLabelText(T("ortak.kapat"))[0]);
    expect([lists(u), gate()]).toEqual([0, before]); // kapının eski listesi kendiliğinden geri açılmaz
  });
});

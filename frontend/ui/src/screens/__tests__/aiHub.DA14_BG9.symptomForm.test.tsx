// Author: mertaygn, cglrgrkn
/**
 * DA-14 (K-b42) + BG9 — belirti formu: seçili hayvanın kayıtlı yaşı ve kilosu hazır gelir; Türkçe klavyenin ondalık virgülü ("39,5") geçerli sayıdır
 * (eskiden "Ateş geçersiz" deniyordu). Bozuk kayıt formu yanlış değerle doldurmaz; hasta değişince önceki hastanın değeri kalmaz.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
let mockHasta: Record<string, unknown> = {};
const mockTost = jest.fn();
const mockOnay = jest.fn(async () => true);
const mockPost = jest.fn(async (): Promise<Record<string, unknown>> => ({ status: "error" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockPost(...(a as [])),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: (...a: unknown[]) => mockOnay(...(a as [])),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: mockResearch }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: mockHasta }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const ac = (hasta: Record<string, unknown>) => {
  mockHasta = hasta;
  const u = render(<AiHubScreen />);
  fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  return u;
};
const deger = (u: ReturnType<typeof render>, etiket: string) => u.getByLabelText(etiket).props.value;
const degerlendir = async (u: ReturnType<typeof render>) => {
  fireEvent.press(u.getByText("Öksürük"));
  fireEvent.press(u.getByText("Ateş"));
  await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
};

describe("DA-14 — kayıtlı yaş ve kilo formda hazır", () => {
  it("KRİTİK: yaş ve kilo dolu gelir (TR'de virgüllü), nabız / ateş boş; gövdeye SAYI olarak gider", async () => {
    const u = ac({ id: "h1", name: "Zeytin", age: "3", weight: "4.5" });
    expect([deger(u, "Yaş"), deger(u, "Kilo (kg)")]).toEqual(["3", "4,5"]);
    expect(u.getByLabelText("Ateş (°C)").props.value).toBe("");
    await degerlendir(u);
    expect((mockPost.mock.calls.at(-1) as unknown[]).slice(0, 2)).toMatchObject(["/ai/disease", { age: 3, weight: 4.5 }]);
  });

  it("KRİTİK: hasta değişince yeni hastanın değeri gelir; kayıtta yoksa ya da sayı değilse BOŞ", () => {
    ac({ id: "h1", name: "Zeytin", age: "3", weight: "4.5" }).unmount();
    const u = ac({ id: "h2", name: "Boncuk", age: "iki yaş" });
    expect([deger(u, "Yaş"), deger(u, "Kilo (kg)")]).toEqual(["", ""]);
  });

  it("KRİTİK: ekrandan çıkıp dönünce elle yazılanlar durur (kayıttaki yaş üstüne yazılmaz)", () => {
    const h = { id: "h4", name: "Fındık", age: "3" };
    const u = ac(h);
    fireEvent.changeText(u.getByLabelText("Yaş"), "5");
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), "39,2");
    u.unmount();
    const v = ac(h);
    expect([deger(v, "Yaş"), v.getByLabelText("Ateş (°C)").props.value]).toEqual(["5", "39,2"]);
  });

  it("EN: ondalık noktalı gelir", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    mockHasta = { id: "h3", name: "Tarçın", weight: "4.5" };
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Disease")[0]);
    expect(deger(u, "Weight (kg)")).toBe("4.5");
  });
});

describe("DA-14 — ortalama notu yalnız YAZILMAYAN değerleri sayar", () => {
  beforeEach(() => { mockPost.mockResolvedValue({ status: "success", results: [{ disease: "gastroenteritis", probability: 0.8 }] }); });
  afterEach(() => { mockPost.mockResolvedValue({ status: "error" }); });
  const not = (u: ReturnType<typeof ac>) => u.queryByText(/sağlıklı bir kedinin ortalaması/)?.props.children;

  it("KRİTİK: kilo kayıttan geldiyse 'kilo ~4 kg' denmez", async () => {
    const u = ac({ id: "o1", name: "Minnoş", age: "7", weight: "4.8" });
    await degerlendir(u);
    expect(not(u)).toContain("Yazmadığınız değerler için sağlıklı bir kedinin ortalaması kullanıldı: nabız ~140, ateş ~38,5 °C. Ölçtüğünüz değerleri yazarsanız sonuç daha isabetli olur.");
  });

  it("yalnız kilo eksikse yalnız kilo", async () => {
    const u = ac({ id: "o2", name: "Boncuk" });
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), "39");
    fireEvent.changeText(u.getByLabelText("Nabız (atım/dk)"), "150");
    await degerlendir(u);
    expect(not(u)).toContain("kullanıldı: kilo ~4 kg. ");
  });

  it("üçü de yazıldıysa not çizilmez; ekrandan çıkıp dönünce doğru kalır", async () => {
    const h = { id: "o3", name: "Zeytin", weight: "4.5" };
    const u = ac(h);
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), "39");
    await degerlendir(u);
    expect(not(u)).toContain("kullanıldı: nabız ~140. ");
    u.unmount();
    expect(not(ac(h))).toContain("kullanıldı: nabız ~140. ");
  });

  it("KARŞIT: üç değer de yazıldıysa not yok", async () => {
    const u = ac({ id: "o4", name: "Duman", weight: "4.5" });
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), "39");
    fireEvent.changeText(u.getByLabelText("Nabız (atım/dk)"), "150");
    await degerlendir(u);
    expect(u.getByText(/^Değerlendirme: /)).toBeTruthy();
    expect(not(u)).toBeUndefined();
  });
});

it("KRİTİK (DA-21): sonuç kartında 'Geçmişe kaydet' işareti çıkar — kayıt ekrandaki sonuca bağlanır", async () => {
  mockPost.mockImplementation(async (...a: unknown[]) => (a[0] === "/ai/log"
    ? { status: "success", id: 41 } : { status: "success", results: [{ disease: "gastroenteritis", probability: 0.8 }] }));
  const u = ac({ id: "k1", name: "Zeytin" });
  await degerlendir(u);
  await act(async () => { await Promise.resolve(); });
  expect(u.getByTestId("gecmise-kaydet")).toBeTruthy();
  expect(u.getByRole("checkbox", { name: "Geçmişe kaydet" }).props.accessibilityState.checked).toBe(true);
  mockPost.mockImplementation(async () => ({ status: "error" }));
});

describe("BG9 — ondalık virgül", () => {
  it.each([["39,5", 39.5], ["39.5", 39.5], [" 38 ", 38]])("KRİTİK: ateş %s kabul edilir, modele %s gider", async (yazilan, giden) => {
    const u = ac({ id: `v${yazilan}`, name: "Pamuk" });
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), yazilan);
    mockTost.mockClear(); mockPost.mockClear();
    mockPost.mockResolvedValueOnce({ status: "success", results: [{ disease: "gastroenteritis", probability: 0.8 }] });
    await degerlendir(u);
    expect(mockTost.mock.calls.filter(([, tur]) => tur === "error" || tur === "warning")).toEqual([]);
    expect((mockPost.mock.calls[0] as unknown[]).slice(0, 2)).toMatchObject(["/ai/disease", { temp: giden }]);
  });

  it.each(["55", "otuz"])("KARŞIT: %s hâlâ reddedilir, istek gitmez", async (yazilan) => {
    const u = ac({ id: `r${yazilan}`, name: "Pamuk" });
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), yazilan);
    mockTost.mockClear(); mockPost.mockClear();
    await degerlendir(u);
    expect(u.getByTestId("analiz-hata-kutusu")).toBeTruthy(); // 2.4.5 #20: hata yalnız kutuda, bildirim yok
    expect(mockTost).not.toHaveBeenCalled();
    expect(mockPost.mock.calls.filter((c: unknown[]) => c[0] === "/ai/disease")).toHaveLength(0);
  });
});

describe("GK6 YENİ-1 — olası olmayan ateş sorulur (yazım yanlışı mı)", () => {
  beforeEach(() => { mockOnay.mockReset().mockResolvedValue(true); mockTost.mockClear(); mockPost.mockClear(); });
  const istekler = () => (mockPost.mock.calls as unknown[][]).filter((c) => c[0] === "/ai/disease");
  let hasta = 0; // form hasta başına hatırlanır: aynı ateşi deneyen iki test aynı hastayı paylaşmasın
  const ates = async (yazilan: string) => {
    const u = ac({ id: `a${++hasta}`, name: "Pamuk" });
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), yazilan);
    await degerlendir(u);
    return u;
  };

  it.each([["45", "45", 45], ["43,1", "43,1", 43.1], ["31,9", "31,9", 31.9]])("KRİTİK: %s °C → sorar; onaylanınca değer DEĞİŞMEDEN gider", async (yazilan, soruda, giden) => {
    await ates(yazilan);
    expect(mockOnay).toHaveBeenCalledTimes(1);
    expect(mockOnay).toHaveBeenCalledWith("Ateş doğru yazıldı mı?", expect.stringContaining(`Ateş kutusunda ${soruda} °C yazıyor.`), "Değer doğru, devam et");
    expect((istekler()[0] as unknown[])[1]).toMatchObject({ temp: giden });
  });

  it("KRİTİK: iptal edilince istek gitmez, yazılan değer kutuda durur, hata iletisi çıkmaz; düzeltilince sorulmadan sürer", async () => {
    mockOnay.mockResolvedValue(false);
    const u = await ates("45");
    expect(istekler()).toHaveLength(0);
    expect(deger(u, "Ateş (°C)")).toBe("45");
    expect(mockTost).not.toHaveBeenCalled();
    mockOnay.mockClear();
    fireEvent.changeText(u.getByLabelText("Ateş (°C)"), "39,5");
    const saat = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 1000); // `Button` 400 ms içindeki ikinci basışı yutar
    await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
    saat.mockRestore();
    expect(mockOnay).not.toHaveBeenCalled();
    expect((istekler()[0] as unknown[])[1]).toMatchObject({ temp: 39.5 });
  });

  it.each(["32", "36", "41,5", "43", ""])("KARŞIT: '%s' sorulmaz, doğrudan değerlendirilir", async (yazilan) => {
    await ates(yazilan);
    expect(mockOnay).not.toHaveBeenCalled();
    expect(istekler()).toHaveLength(1);
  });
});

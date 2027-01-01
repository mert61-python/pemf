// Author: mertaygn, cglrgrkn
/**
 * BG79 · Y777 (2) — elektrik kesintisinde yarıda kalan seans Ana Ekran'da ve Seans'ta TEK satırla söylenir: "Boncuk'un seansı yarıda kaldı,
 * 41 sn sürdü." ✕ → `/seen` gider, satır bir daha çıkmaz. Yalnız bildirir: hiçbir sürüş isteği gitmez.
 * Geç gelen veri (S-242.5): açılışta sunucu hazır değildir; bağlantı gelince satır çizilir.
 * GERÇEK: iki ekran, bileşen, apiClient. Sahte: fetch, bağlamlar, ağır alt parçalar.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockCalisan = false;
let mockBagli = true;
let mockTanitim = false;
const mockSnap = () => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: mockCalisan, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
});
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap(), wsConnected: mockBagli, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    donanimBelirsiz: false, tanitimAcik: mockTanitim,
  }),
}));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, isExpert: mockKip === "veterinarian", isResearcher: mockKip === "researcher" }),
}));
let mockKimlik = "v@x.com";
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/OperatorContext", () => {
  const op = () => ({ operatorEmail: mockKimlik, active: null, operators: [] });
  return { useOperator: op, useOperatorOptional: op };
});
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(), selectedPatient: null, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { setActiveProfile } from "@/services/activeProfile";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { genitive } from "@/utils/genitive";

jest.mock("@/utils/genitive", () => ({ genitive: jest.fn(jest.requireActual("@/utils/genitive").genitive) }));

const depo = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
let sunucu: unknown; // `/session/interrupted` yanıtı; null = sunucu hazır değil (503)
let istekler: string[];
const yanit = (o: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, headers: { get: () => null }, json: async () => o, text: async () => JSON.stringify(o) });
const YARIM = { id: 7, patient_name: "Boncuk", mode: "Otomatik", started_epoch: 1, driven_seconds: 41, planned_minutes: 5 };

beforeEach(() => {
  mockCalisan = false; mockBagli = true; mockTanitim = false; mockKip = "veterinarian"; mockKimlik = "v@x.com";
  sunucu = { session: YARIM }; istekler = [];
  (global as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    istekler.push(`${init?.method ?? "GET"} ${yol}${init?.body ? ` ${String(init.body)}` : ""}`);
    if (yol === "/session/interrupted") return sunucu === null ? yanit({ detail: "hazır değil" }, 503) : yanit(sunucu);
    if (yol === "/session/active") return yanit({ is_active: false });
    if (yol.endsWith("/seen")) return yanit({ status: "ok" });
    return yanit([]);
  });
});
const yazmalar = () => istekler.filter((i) => !i.startsWith("GET "));

describe.each([["Ana Ekran", DashboardScreen], ["Seans", ControlScreen]] as const)("%s", (_ad, Ekran) => {
  const ac = async () => {
    const u = render(<Ekran />);
    await act(async () => {});
    return u;
  };
  const yenile = async (u: ReturnType<typeof render>) => {
    u.rerender(<Ekran />);
    await act(async () => {});
  };
  const metin = (u: ReturnType<typeof render>) => u.queryByTestId("yarida-kalan-seans-metin")?.props.children ?? null;

  it("KRİTİK: tek satır kimin seansı olduğunu ve kaç saniye sürdüğünü söyler; bobin sürmez, seans başlatmaz", async () => {
    const u = await ac();
    expect(metin(u)).toBe("Boncuk'un seansı yarıda kaldı, 41 sn sürdü.");
    expect(yazmalar()).toEqual([]);
  });

  it("KRİTİK: ✕ sunucuya «görüldü» yazar ve satır kalkar; yanıt gecikse de bağlantı tazelenince geri gelmez", async () => {
    const u = await ac();
    await act(async () => { fireEvent.press(u.getByTestId("yarida-kalan-seans-kapat")); });
    expect(metin(u)).toBeNull();
    expect(yazmalar()).toEqual(["POST /session/interrupted/7/seen {}"]);
    mockBagli = false;
    await yenile(u);
    mockBagli = true;
    await yenile(u);
    expect(metin(u)).toBeNull();
  });

  it("KRİTİK SIRA (2.4.5): ✕'ten sonra satırın yeri aynı yükseklikte boş kalır (düğmeler parmağın altına kaymaz); bobinler çalışınca bırakılır", async () => {
    const u = await ac();
    expect(u.queryByTestId("held-space")).toBeNull();
    fireEvent(u.getByTestId("yarida-kalan-seans"), "layout", { nativeEvent: { layout: { height: 64 } } });
    await act(async () => { fireEvent.press(u.getByTestId("yarida-kalan-seans-kapat")); });
    expect(u.getByTestId("held-space").props.style).toEqual({ height: 64 });
    await yenile(u);
    expect(u.queryByTestId("held-space")).not.toBeNull(); // kendiliğinden kapanmaz
    mockCalisan = true;
    await yenile(u);
    expect(u.queryByTestId("held-space")).toBeNull();
    mockCalisan = false; sunucu = { session: null };
    await yenile(u);
    expect(u.queryByTestId("held-space")).toBeNull(); // eski yer geri gelmez
  });

  it("GEÇ GELEN VERİ: açılışta sunucu hazır değil → satır yok; bağlantı gelince çizilir", async () => {
    sunucu = null; mockBagli = false;
    const u = await ac();
    expect(metin(u)).toBeNull();
    sunucu = { session: YARIM }; mockBagli = true;
    await yenile(u);
    expect(metin(u)).toContain("41 sn sürdü");
  });

  it("bobinler çalışırken satır yok ve sorulmaz; durunca yeniden sorulur", async () => {
    mockCalisan = true;
    const u = await ac();
    expect(metin(u)).toBeNull();
    expect(istekler.filter((i) => i.includes("/interrupted"))).toEqual([]);
    mockCalisan = false;
    await yenile(u);
    expect(metin(u)).toContain("yarıda kaldı");
    mockCalisan = true;
    await yenile(u);
    expect(metin(u)).toBeNull();
  });

  it("KRİTİK: tanıtım açılınca gerçek hastanın adı görünmez", async () => {
    const u = await ac();
    (genitive as jest.Mock).mockClear();
    mockTanitim = true;
    await yenile(u);
    expect(metin(u)).toBeNull();
    expect(genitive).not.toHaveBeenCalled(); // satır tek karede bile kurulmaz
  });

  it("KRİTİK: profil değişince önceki profilin satırı kalmaz", async () => {
    const u = await ac();
    mockKip = "researcher"; sunucu = { session: null };
    await yenile(u);
    expect(metin(u)).toBeNull();
  });

  it("GEÇ GELEN VERİ: önceki profilin yanıtı profil değiştikten sonra gelirse yazılmaz", async () => {
    let birak: (v: unknown) => void = () => undefined;
    const asil = global.fetch;
    let ilk = true;
    (global as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
      if (String(url).endsWith("/session/interrupted") && ilk) { ilk = false; return new Promise((r) => { birak = r; }); }
      return asil(url, init);
    });
    const u = await ac();
    mockKip = "researcher"; sunucu = { session: null };
    await yenile(u);
    await act(async () => { birak(await yanit({ session: YARIM })); });
    expect(metin(u)).toBeNull();
  });

  it("kimlik seçilmemişse ad yazılmaz; bir dakikadan uzun seans dakika + saniye; ek kurulamayan ad eksiz cümleyle", async () => {
    mockKimlik = "";
    sunucu = { session: { ...YARIM, driven_seconds: 192 } };
    const u = await ac();
    expect(metin(u)).toBe("Son seans yarıda kaldı, 3 dk 12 sn sürdü.");
    u.unmount();
    mockKimlik = "v@x.com"; sunucu = { session: { ...YARIM, patient_name: "Örnek 12" } };
    const v = await ac();
    expect(metin(v)).toBe("Örnek 12: seans yarıda kaldı, 41 sn sürdü.");
    v.unmount();
    sunucu = { session: { id: 8, driven_seconds: 5 } }; // kayıtta ad yok
    const y = await ac();
    expect(metin(y)).toBe("Son seans yarıda kaldı, 5 sn sürdü.");
  });

  it("KRİTİK (Y861): araştırmada satır ve kapatma düğmesi «deney» der (adlı, eksiz, adsız)", async () => {
    mockKip = "researcher";
    const clear = setActiveProfile("researcher");
    for (const [name, text] of [["Boncuk", "Boncuk'un deneyi yarıda kaldı, 41 sn sürdü."], ["Örnek 12", "Örnek 12: deney yarıda kaldı, 41 sn sürdü."], [undefined, "Son deney yarıda kaldı, 41 sn sürdü."]]) {
      sunucu = { session: { ...YARIM, patient_name: name } };
      const u = await ac();
      expect(metin(u)).toBe(text);
      expect(u.getByLabelText("Yarıda kalan deney satırını kapat")).toBeTruthy();
      u.unmount();
    }
    clear();
  });
});

it("İngilizce arayüzde aynı satır İngilizce", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec("en", depo); });
  const u = render(<DashboardScreen />);
  await act(async () => {});
  expect(u.getByTestId("yarida-kalan-seans-metin").props.children).toBe("Boncuk's session was cut short after 41s.");
  expect(u.getByLabelText("Dismiss the interrupted session line")).toBeTruthy();
  await act(async () => { await dilSec("tr", depo); });
  __bayrakTestiAyarla(null);
});

it("tanıtım deposu bu soruyu gerçek sunucuya bırakmaz", () => {
  const serit = tanitimDeposu.seridiBagla();
  tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" });
  expect(tanitimDeposu.yanitla("GET", "/session/interrupted")).toEqual({ deger: { session: null } });
  serit();
});

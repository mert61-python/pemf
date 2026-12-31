// Author: mertaygn, cglrgrkn
/**
 * AI Pro paneli, web — ACİL DURDUR ya da kart kopması sonrasında yazılar durdurmayla BİRLİKTE değişir.
 *  BG96 — kilit kurulduktan sonra "Seans onaylanan hedefle sürüyor" ve «AI Pro'yu Durdur» kalıyor, durum 3 sn'lik yoklamayı bekliyordu; kare
 *         yokken eski kuyu halkaları siyah kutuda duruyordu.
 *  BG67 — onaylanan seans kilit yüzünden başlamadıysa pencere kilidin NEDENİNİ söyler (sunucunun yanıtı yalnız "kilitli" diyor).
 * GERÇEK: panel, `latchNotice`, katalog. SAHTE: ağ, canlı durum.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockStatus: Record<string, unknown> = {};
let mockLive: Record<string, unknown> = {};
let mockFresh: unknown = null;
let mockStart: { status: number; detail?: string } | "timeout" | "offline" | null = null;
const mockGet = jest.fn(async (path: string): Promise<unknown> => {
  if (path === "/ai/hazirlik") return { moduller: [{ modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] };
  if (path === "/dashboard-snapshot") return mockFresh;
  return mockStatus;
});
type Options = { onHttpError?: (status: number, detail?: string) => void; onTimeout?: () => void };
const mockPost = jest.fn(async (path: string, _b?: unknown, _f?: unknown, o?: Options): Promise<unknown> => {
  if (path === "/ai/pro/propose") {
    return {
      proposalId: "p-1",
      specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
        e_field: 0, model: "petri", target_label: "Kuyu C6", odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      meta: {},
      expiresAt: 0,
    };
  }
  if (path === "/ai/pro/start" && mockStart) {
    if (mockStart === "timeout") o?.onTimeout?.();
    else if (mockStart !== "offline") o?.onHttpError?.(mockStart.status, mockStart.detail);
    return null;
  }
  return { status: "success" };
});
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => (mockGet as unknown as (...b: unknown[]) => unknown)(...a),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true, haveRealData: true, ...mockLive }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return { CameraView: R.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "@/i18n";

import { AiProPanel } from "../AiProPanel";
import { textOf } from "@/components/ui/__tests__/textOf";

const WELLS = [{ id: 11, label: "Kuyu C6", pxn: [0.5, 0.5], selectable: true }, { id: 12, label: "Kuyu C7", pxn: [0.6, 0.5], selectable: true }];
const IDLE = { active: false, localized: false, model: "petri", targetsModel: "petri", targets: WELLS };
const DRIVING = { ...IDLE, active: true, organId: 11, ownerClientId: "web-id" };
const LATCH = { aktif: true, neden: "stm_kopma" };
const ON = { stm: "online", estopMandali: { aktif: false } };
const LOCKED = { stm: "online", estopMandali: LATCH };
const RUNS = /Seans onaylanan hedefle sürüyor/;
const STOPPING = "Durduruluyor…";
const STOP = "AI Pro'yu Durdur";

const panel = () => <AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />;
type View = ReturnType<typeof render>;
const settle = () => act(async () => { await Promise.resolve(); });
const pass = async (ms: number, step = 250) => {
  for (let t = 0; t < ms; t += step) await act(async () => { jest.advanceTimersByTime(step); await Promise.resolve(); });
};
const live = async (u: View, next: Record<string, unknown>) => { mockLive = next; u.rerender(panel()); await settle(); };
const statusReads = () => mockGet.mock.calls.filter((c) => c[0] === "/ai/pro/status").length;

beforeEach(async () => {
  jest.useFakeTimers();
  mockStatus = { ...DRIVING };
  mockLive = { snapshot: ON };
  mockFresh = null;
  mockStart = null;
  mockGet.mockClear();
  mockPost.mockClear();
  await act(async () => { await i18n.changeLanguage("tr"); });
});
afterEach(() => jest.useRealTimers());

async function open() {
  const u = render(panel());
  await settle();
  await settle();
  return u;
}

describe("BG96 — kilit kurulunca", () => {
  it("KRİTİK: 'sürüyor' o an kalkar, durum 3 sn beklenmeden okunur ve düğme başlatmaya döner", async () => {
    const u = await open();
    expect(u.getByText(RUNS)).toBeTruthy();
    expect(u.getByText(STOP)).toBeTruthy();
    const frame = { remainingSec: 600 }; // web'de kalan süre kareyle gelir; kilitten sonra son kare ekranda kalır
    await live(u, { snapshot: ON, aiVisionData: frame });
    expect(u.getByText("10:00")).toBeTruthy();
    const before = statusReads();
    await live(u, { snapshot: LOCKED, aiVisionData: frame });
    expect(u.queryByText(RUNS)).toBeNull();
    expect(u.queryByText(STOP)).toBeNull();
    expect(u.getByText(STOPPING)).toBeTruthy();
    expect(u.queryByText("10:00")).toBeNull(); // kalan süre de saymaz
    expect(statusReads()).toBe(before + 1);
    mockStatus = { ...IDLE }; // sunucunun döngüsü bir turda biter
    await pass(1000);
    expect(u.queryByText(STOPPING)).toBeNull();
    expect(u.getByText("Hazırlığı Başlat")).toBeTruthy();
    const after = statusReads();
    await pass(1000);
    expect(statusReads() - after).toBeLessThanOrEqual(1); // sık okuma yalnız durdurma sürerken
  });

  it("KRİTİK: sunucunun döngüsü takılırsa düğme basılabilir kalır ve durdurma yine gider", async () => {
    const u = await open();
    await live(u, { snapshot: LOCKED });
    await pass(6000);
    await act(async () => { fireEvent.press(u.getByText(STOPPING)); });
    expect(mockPost.mock.calls.map((c) => c[0])).toContain("/ai/pro/stop");
  });

  it("yanıt yoldayken kilit açılırsa sık okuma sürüp gitmez", async () => {
    const u = await open();
    let answer: () => void = () => undefined;
    mockGet.mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve(mockStatus); }));
    await live(u, { snapshot: LOCKED });
    await live(u, { snapshot: ON });
    await act(async () => { answer(); await Promise.resolve(); });
    const before = statusReads();
    await pass(6000);
    expect(statusReads() - before).toBeLessThanOrEqual(2); // yalnız 3 sn'lik olağan okuma
  });

  it("GEÇ GELEN VERİ: kilit önce, 'seans sürüyor' durumu sonra gelirse de aynı", async () => {
    mockStatus = { ...IDLE };
    mockLive = { snapshot: LOCKED };
    const u = await open();
    expect(u.queryByText(STOPPING)).toBeNull(); // seans yokken "durduruluyor" denmez
    mockStatus = { ...DRIVING };
    await pass(3000);
    expect(u.queryByText(RUNS)).toBeNull();
    expect(u.getByText(STOPPING)).toBeTruthy();
  });

  it("kart bağlı değilse 'sürüyor' denmez, Durdur düğmesi durur; canlı durum hiç gelmediyse yazı kalır", async () => {
    const u = await open();
    await live(u, { snapshot: { stm: "offline" } });
    expect(u.queryByText(RUNS)).toBeNull();
    expect(u.getByText(STOP)).toBeTruthy();
    await live(u, { snapshot: { stm: "offline" }, haveRealData: false });
    expect(u.getByText(RUNS)).toBeTruthy();
  });

  it("KRİTİK: kutuda kare yokken kuyu halkası çizilmez; kare gelince çizilir, son karede de durur", async () => {
    const u = await open();
    fireEvent(u.getByTestId("ai-pro-kamera-alani"), "layout", { nativeEvent: { layout: { width: 600 } } });
    expect(u.queryByTestId("hedef-halka-11")).toBeNull();
    await live(u, { snapshot: ON, aiVisionData: { imageBase64: "AAAA", imageW: 640, imageH: 480 } });
    expect(u.getByTestId("hedef-halka-11")).toBeTruthy();
    mockStatus = { ...IDLE };
    await pass(3000);
    expect(u.getByTestId("aipro-son-goruntu")).toBeTruthy();
    expect(u.getByTestId("hedef-halka-11")).toBeTruthy();
    await live(u, { snapshot: LOCKED });
    expect(u.queryByTestId("hedef-halka-11")).toBeNull();
  });
});

describe("BG67 — onaylanan seans başlamadı", () => {
  const DETAIL = "ACİL DURDUR KİLİTLİ — yeni başlatma reddedildi.";
  let u: View;
  async function approve(answer: typeof mockStart = { status: 409, detail: DETAIL }) {
    mockStatus = { ...IDLE };
    u = await open();
    await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
    await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
    mockStatus = { ...IDLE, localized: true, hazirlikActive: true };
    await pass(3000, 1000);
    mockStart = answer;
    await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
    await settle();
    return textOf(u.getByTestId("ai-onay-hata"));
  }

  it("KRİTİK GK6 YENİ-C17: yanıt gecikince 'ulaşmadı, tekrar deneyin' denmez — seans sonradan başlayabilir, eylem ACİL DURDUR", async () => {
    expect(await approve("timeout")).toContain("Yanıt gecikti; seans birazdan başlayabilir. Başlamasını istemiyorsanız bu pencereyi kapatıp ACİL DURDUR'a basın.");
  });

  const prepStarts = () => mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length;
  const dismiss = async () => { await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); }); await settle(); };

  it("KRİTİK GK6 YENİ-C19: yanıtı gelmeyen başlatmanın penceresi kapatılınca hazırlık yeniden İSTENMEZ, yanıltıcı ileti çıkmaz; geç başlayan seans görünür", async () => {
    await approve("timeout");
    const before = prepStarts();
    await dismiss();
    expect(u.queryByTestId("ai-onay-onayla")).toBeNull();
    expect(prepStarts()).toBe(before);
    expect(u.queryByText(/ulaşmadı/)).toBeNull();
    mockStatus = { ...DRIVING }; // sunucu isteği sonunda işledi
    await pass(3000);
    expect(u.getByText(STOP)).toBeTruthy();
  });

  it("KARŞIT: sunucu reddettiyse pencere kapanınca hazırlık eskisi gibi sürer", async () => {
    await approve();
    const before = prepStarts();
    await dismiss();
    expect(prepStarts()).toBe(before + 1);
  });

  it("bağlantı hiç kurulamadıysa eski yazı", async () => {
    expect(await approve("offline")).toContain("Komut sunucuya ulaşmadı — tekrar deneyin.");
  });

  it("KRİTİK: cihaz kilitliyse pencere kilidin nedenini ve yapılacağı yazar", async () => {
    mockFresh = { estopMandali: LATCH };
    const shown = await approve();
    expect(shown).toContain("ACİL DURDUR KİLİTLİ — yeni başlatma kapalı. Neden: ");
    expect(shown).toContain("Kilidi aç");
    expect(shown).not.toContain("reddedildi");
  });

  it("KRİTİK 2.4.5 #5: pencerede başka hata yazarken kilit gelirse sönük düğmenin nedeni de yazar; hata zaten kilidi söylüyorsa yinelenmez", async () => {
    const REASON = i18n.t("kontrol.ekran.onceKilidiAcin", { dugme: i18n.t("guvenlik.mandal.sifirla") });
    const seen = () => [u.getByTestId("ai-onay-onayla").props.accessibilityState?.disabled === true, u.queryByTestId("ai-onay-once-kilit") && textOf(u.getByTestId("ai-onay-once-kilit"))];
    const shown = await approve("timeout");
    expect(seen()).toEqual([false, null]);
    await live(u, { snapshot: LOCKED });
    expect(seen()).toEqual([true, REASON]);
    expect(textOf(u.getByTestId("ai-onay-hata"))).toBe(shown);
    await live(u, { snapshot: ON });
    expect(seen()).toEqual([false, null]);
    u.unmount();
    mockFresh = { estopMandali: LATCH };
    expect(await approve()).toContain("Kilidi aç");
    await live(u, { snapshot: LOCKED });
    expect(seen()).toEqual([true, null]);
  });

  it("KARŞIT: kilit yoksa ya da okunamadıysa sunucunun gerekçesi yazar", async () => {
    mockFresh = { estopMandali: { aktif: false } };
    expect(await approve()).toContain(DETAIL);
    mockFresh = null;
    expect(await approve()).toContain(DETAIL);
  });
});

describe("2.4.5 #9 — cihaz kilitliyken AI Pro başlatma düğmeleri sönük, nedeni altında", () => {
  const REASON = () => i18n.t("kontrol.ekran.onceKilidiAcin", { dugme: i18n.t("guvenlik.mandal.sifirla") });
  const START = "AI Pro otonom seansı başlat";
  const off = (u: View, label: string) => u.getByLabelText(label).props.accessibilityState?.disabled === true;

  it("KRİTİK SIRA (geç gelen kilit): kilit gelince söner ve neden yazar, basınca istek gitmez; açılınca döner", async () => {
    mockStatus = { ...IDLE };
    const u = await open();
    await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
    expect([off(u, START), u.queryAllByText(REASON()).length]).toEqual([false, 0]);
    await live(u, { snapshot: LOCKED });
    expect([off(u, START), u.queryAllByText(REASON()).length]).toEqual([true, 1]);
    expect(u.getByLabelText(START).props.accessibilityHint).toBe(REASON());
    mockPost.mockClear();
    await act(async () => { fireEvent.press(u.getByLabelText(START)); });
    expect(mockPost).not.toHaveBeenCalled();
    await live(u, { snapshot: ON });
    expect([off(u, START), u.queryAllByText(REASON()).length]).toEqual([false, 0]);
  });

  it("KRİTİK SIRA (YE-3): kart çıkınca Başlat söner ve nedeni yazar, takılınca döner", async () => {
    const MISSING = i18n.t("ana.cihaz.bulunamadi");
    mockStatus = { ...IDLE };
    const u = await open();
    await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
    await live(u, { snapshot: { stm: "warning", estopMandali: { aktif: false } } });
    expect([off(u, START), u.queryAllByText(MISSING).length]).toEqual([true, 1]);
    mockPost.mockClear();
    await act(async () => { fireEvent.press(u.getByLabelText(START)); });
    expect(mockPost).not.toHaveBeenCalled();
    await live(u, { snapshot: ON });
    expect([off(u, START), u.queryAllByText(MISSING).length]).toEqual([false, 0]);
  });

  it("KRİTİK: öneri penceresi açıkken kilit gelirse onay söner ve nedeni yazar, Reddet açık kalır; kilit açılınca onay döner", async () => {
    mockStatus = { ...IDLE };
    const u = await open();
    await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
    await act(async () => { fireEvent.press(u.getByLabelText(START)); });
    await live(u, { snapshot: LOCKED });
    expect(u.getByTestId("ai-pro-hazirlik-durdur").props.accessibilityState?.disabled).toBeFalsy(); // durdurma yönü kilide bağlı değil
    await live(u, { snapshot: ON });
    mockStatus = { ...IDLE, localized: true, hazirlikActive: true };
    await pass(3000, 1000);
    const approve = () => u.getByTestId("ai-onay-onayla").props.accessibilityState?.disabled === true;
    expect([approve(), u.queryByTestId("ai-onay-once-kilit")]).toEqual([false, null]);
    await live(u, { snapshot: LOCKED });
    expect(approve()).toBe(true);
    expect(u.getByTestId("ai-onay-once-kilit")).toHaveTextContent(REASON());
    expect(u.getByLabelText(i18n.t("ai.pro.onay.oneriyiReddet")).props.accessibilityState?.disabled).toBeFalsy();
    mockPost.mockClear();
    await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
    expect(mockPost.mock.calls.map((c) => c[0])).not.toContain("/ai/pro/approve");
    await live(u, { snapshot: ON });
    expect([approve(), u.queryByTestId("ai-onay-once-kilit")]).toEqual([false, null]);
  });

  it("KARŞIT: sürüşü kapalı kedide düğme yalnız analiz yapar → kilit onu söndürmez", async () => {
    mockStatus = { active: false, kediAiProSurusAcik: false };
    mockLive = { snapshot: LOCKED };
    const u = render(<AiProPanel patientName="Pamuk" secilebilirModeller={["kedi"]} kullaniciKipi="veterinarian" />);
    await settle();
    await settle();
    expect(off(u, i18n.t("ai.pro.dugme.analizOneriEtiket"))).toBe(false);
    expect(u.queryByText(REASON())).toBeNull();
  });
});

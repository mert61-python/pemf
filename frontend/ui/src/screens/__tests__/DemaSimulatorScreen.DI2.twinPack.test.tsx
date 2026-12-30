// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98 · sözleşme v2 §2) · Y812 — Simülasyon sekmesinde ikiz paketi (WEB): keşif `GET /ikiz/ikiz-paketi.json` 200 → sekmede iki
 * görünüm arasında SEÇİM çıkar (Studio | Dijital ikiz; açılış Studio). İkiz (`/ikiz/index.html?dil=`) YALITILMIŞ çerçevede
 * (`sandbox="allow-scripts"`), hedef köken "*", gelen ileti YALNIZ o çerçeve + "null" köken; başlık / etiket / yükleniyor / yeniden yükle
 * metinleri ikizinki. Paket yoksa seçim yok, Studio çizilir (o da yalıtılmış, `allow-forms` ile). Keşif sonucu adres başına bellekte;
 * yeniden yüklemede yeniden sorulur.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "" } }));
const mockKesif = jest.fn();
jest.mock("@/services/twinBridge", () => ({
  ...jest.requireActual("@/services/twinBridge"),
  ikizPaketiVarMi: (...a: unknown[]) => mockKesif(...a),
}));
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiGet: jest.fn(async () => null),
}));
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DemaSimulatorScreen, ikizKesifOnbellegi } from "@/screens/DemaSimulatorScreen";
import { simulatorFrame } from "@/screens/__tests__/simulatorFrame";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const KOKEN = "http://192.168.1.5:8000";
const HAZIR = JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["geometri"] });

describe("DI2 ikiz paketi — web", () => {
  let f: ReturnType<typeof simulatorFrame>;
  beforeEach(() => {
    jest.useFakeTimers();
    ikizKesifOnbellegi.clear();
    mockKesif.mockReset();
    Object.assign(mockCtx, {
      snapshot: { stm: "online", coils: [] },
      wsConnected: true,
      alanHaritasi: null,
      alanAbone: jest.fn(),
      ikizAbone: jest.fn(),
      ikizDinle: jest.fn(() => () => undefined),
    });
    f = simulatorFrame();
  });
  afterEach(() => {
    jest.useRealTimers();
    f.restore();
  });

  const ciz = () => render(<DemaSimulatorScreen />, f.renderOptions);
  type Ekran = ReturnType<typeof render>;
  const sec = (u: Ekran, ad: string) => act(async () => fireEvent.press(u.getByRole("tab", { name: T(ad) })));
  /** Paket bulundu, kullanıcı "Dijital ikiz" görünümünü seçti. */
  async function ikizSecili() {
    mockKesif.mockResolvedValue(true);
    const u = ciz();
    await act(async () => {});
    await sec(u, "dema.ikizBaslik");
    return u;
  }

  it("paket VAR → görünüm seçimi; seçilince yalıtılmış ikiz çerçevesi, '*' hedef, yalnız 'null' köken; yeniden yükleme yeniden sorar", async () => {
    mockKesif.mockResolvedValue(true);
    const u = ciz();
    expect(u.queryAllByRole("tab")).toHaveLength(0); // henüz bilinmiyor
    await act(async () => {});
    expect(mockKesif).toHaveBeenCalledWith(KOKEN);
    expect(u.getByTestId("simulasyon-gorunum").props.accessibilityLabel).toBe(T("dema.gorunum"));
    expect(u.getAllByRole("tab").map((t) => [t.props.accessibilityLabel, t.props.accessibilityState.selected])).toEqual([
      [T("dema.gorunumStudio"), true],
      [T("dema.ikizBaslik"), false],
    ]);
    expect(f.frame(u).props.src).toMatch(/\/simulator\/index\.html\?dil=/); // açılışta Studio
    expect(f.frames).toHaveLength(1); // seçim belirince Studio yeniden yüklenmez
    await sec(u, "dema.ikizBaslik");
    const c = f.frame(u);
    expect(c.props.src).toMatch(/^http:\/\/192\.168\.1\.5:8000\/ikiz\/index\.html\?dil=/);
    expect(c.props.sandbox).toBe("allow-scripts");
    expect(c.props.title).toBe(T("dema.ikizBaslik"));
    expect(u.getAllByText(T("dema.ikizBaslik"))).toHaveLength(2); // sekme + başlık
    expect(u.getByText(T("dema.ikizEtiketi"))).toBeTruthy();
    expect(u.getByText(T("dema.ikizYukleniyor"))).toBeTruthy();
    expect(u.queryByText(T("dema.egitimEtiketi"))).toBeNull();
    expect(u.queryByText(`${KOKEN}/ikiz/index.html`)).toBeNull(); // SHP-12 e: iç adres ekranda yazılmaz
    expect(T("dema.ikizBaslik")).not.toBe("dema.ikizBaslik");
    act(() => f.frame(u).props.onLoad());
    expect(f.last().postMessage).not.toHaveBeenCalled(); // R4-A.2: el sıkışmadan (hazir) önce ikize ileti YOK
    await f.fromFrame(HAZIR, f.last(), KOKEN); // yalıtılmış çerçeve kökeni "null" olmalı
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    await f.fromFrame(HAZIR, {}); // başka pencere
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    expect(f.last().postMessage).not.toHaveBeenCalled(); // reddedilen hazir'lar kanal AÇMAZ
    await f.fromFrame(HAZIR);
    // R4-A.2: tek ileti — '*' hedefle kanal + aktarılan port (yalıtılmış "null" köken hedeflenemez); sonrası porttan
    expect(f.last().postMessage.mock.calls).toHaveLength(1);
    expect(f.last().postMessage.mock.calls[0][1]).toBe("*");
    expect(JSON.parse(f.last().postMessage.mock.calls[0][0]).tur).toBe("pemf.ikiz.kanal");
    expect(f.last().postMessage.mock.calls[0][2]).toHaveLength(1);
    expect((mockCtx.alanAbone as jest.Mock).mock.calls).toEqual([[true]]);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    expect(f.port().listeners.size).toBe(0); // ikizden iş isteği kabul edilmez (köprü salt okur)
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.ikizYenidenYukle"))));
    expect(mockKesif).toHaveBeenCalledTimes(2);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]);
    u.unmount();
  });

  it("önbellek: sonraki açılışta seçim HEMEN çıkar; paket kalktıysa ikizden Studio'ya döner, seçim kalkar", async () => {
    mockKesif.mockResolvedValue(true);
    const u1 = ciz();
    await act(async () => {});
    u1.unmount();
    let coz: (v: boolean) => void = () => {};
    mockKesif.mockReturnValue(new Promise<boolean>((ok) => (coz = ok)));
    const u2 = ciz();
    expect(u2.getAllByRole("tab")).toHaveLength(2);
    await sec(u2, "dema.ikizBaslik");
    expect(f.frame(u2).props.src).toMatch(/\/ikiz\/index\.html/);
    await act(async () => coz(false));
    expect(f.frame(u2).props.src).toMatch(/\/simulator\/index\.html/);
    expect(u2.queryAllByRole("tab")).toHaveLength(0);
    expect(ikizKesifOnbellegi.get(KOKEN)).toBe(false);
    u2.unmount();
  });

  it("görünüm değişince çerçeve YENİDEN kurulur; yeni görünüme yüklenip el sıkışmadan ileti gitmez; eski kanal kapanır", async () => {
    let coz: (v: boolean) => void = () => {};
    mockKesif.mockReturnValue(new Promise<boolean>((ok) => (coz = ok)));
    const u = ciz();
    act(() => f.frame(u).props.onLoad());
    await f.fromFrame(HAZIR); // Studio el sıkıştı
    const studioPort = f.port();
    expect(studioPort.postMessage).toHaveBeenCalled();
    await act(async () => coz(true));
    expect(f.frames).toHaveLength(1); // geç gelen keşif açık Studio'yu bozmaz
    expect(studioPort.close).not.toHaveBeenCalled();
    await sec(u, "dema.ikizBaslik");
    expect(f.frames).toHaveLength(2); // anahtar değişti → YENİ çerçeve (aynı öğe yeniden kullanılmaz)
    expect(studioPort.close).toHaveBeenCalled();
    const ikizPencere = f.last();
    act(() => jest.advanceTimersByTime(2000));
    act(() => f.frame(u).props.onLoad());
    act(() => jest.advanceTimersByTime(1000));
    expect(ikizPencere.postMessage).not.toHaveBeenCalled(); // R4-A.2: yüklü ama el sıkışmadan ileti YOK
    await f.fromFrame(HAZIR);
    expect(ikizPencere.postMessage.mock.calls[0][1]).toBe("*");
    await sec(u, "dema.gorunumStudio");
    expect(f.frames).toHaveLength(3);
    expect(f.frame(u).props.src).toMatch(/\/simulator\/index\.html/);
    expect(u.getByText(T("dema.yukleniyor"))).toBeTruthy();
    u.unmount();
  });

  it("paket YOK → Studio (yalıtılmış, form olayı izinli), seçim yok, ileti el sıkışmadan önce yok; keşif ekrandan çıkıldıktan sonra biterse durum yazılmaz", async () => {
    let coz: (v: boolean) => void = () => {};
    mockKesif.mockReturnValue(new Promise<boolean>((ok) => (coz = ok)));
    const u = ciz();
    expect(u.getByText(T("dema.yukleniyor"))).toBeTruthy();
    expect(u.getByText(T("dema.egitimEtiketi"))).toBeTruthy();
    expect(f.frame(u).props.sandbox).toBe("allow-scripts allow-forms"); // aynı köken izni YOK
    expect(f.frame(u).props.title).toBe(T("dema.baslik"));
    expect(f.frame(u).props.src).not.toMatch(/yerel/); // bilgisayarda sayfa CSP `sandbox` ile sunulur
    act(() => f.frame(u).props.onLoad());
    act(() => jest.advanceTimersByTime(1500));
    expect(f.last().postMessage).not.toHaveBeenCalled();
    u.unmount();
    await act(async () => coz(true));
    expect(ikizKesifOnbellegi.get(KOKEN)).toBe(true); // sonuç önbelleğe yine yazılır (sonraki açılış için)
  });

  it("S-DI.11 GÜVENLİK: ikiz çerçevesi GEZİNİRSE (aynı anahtarda 2. load) köprü KAPANIR — ileti gitmez, gelen yok sayılır, abonelik biter, eylem iletisi", async () => {
    const u = await ikizSecili();
    act(() => f.frame(u).props.onLoad());
    const w = f.last();
    await f.fromFrame(HAZIR);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    expect(u.queryByText(T("dema.ikizGezindi"))).toBeNull();
    act(() => f.frame(u).props.onLoad()); // çerçeve içindeki belge başka adrese gitti (sandbox çerçeve içi gezinmeyi engellemez)
    const gidenOnce = w.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(3000));
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]); // canlı yayın aboneliği biter
    await f.fromFrame(HAZIR);
    act(() => jest.advanceTimersByTime(1000));
    expect(w.postMessage.mock.calls.length).toBe(gidenOnce); // yeni belgenin "hazır"ı köprüyü yeniden AÇMAZ
    expect(u.getByText(T("dema.ikizGezindi"))).toBeTruthy();
    expect(T("dema.ikizGezindi")).not.toBe("dema.ikizGezindi");
    // Yeniden yükle → yeni çerçeve anahtarı → köprü yeniden açılır, ileti kalkar
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.ikizYenidenYukle"))));
    act(() => f.frame(u).props.onLoad());
    expect(u.queryByText(T("dema.ikizGezindi"))).toBeNull();
    // gezinen belgenin "hazır"ı yeni çerçeveye TAŞINMAZ: yeni ikiz kendi el sıkışmasını yapmadan canlı yayına abone olunmaz ve
    // (R4-A.2) ona ileti gitmez; yeni ikiz el sıkışınca köprü açılır
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]);
    expect(f.last().postMessage).not.toHaveBeenCalled();
    await f.fromFrame(HAZIR);
    expect(f.last().postMessage).toHaveBeenCalled();
    u.unmount();
  });

  it("S-DI.11 · Y812: Studio çerçevesi de gezinirse köprü kapanır; 'Yenile' yeni çerçeve kurar", async () => {
    mockKesif.mockResolvedValue(false);
    const u = ciz();
    await act(async () => {});
    act(() => f.frame(u).props.onLoad());
    await f.fromFrame(HAZIR);
    const port = f.port();
    act(() => f.frame(u).props.onLoad());
    expect(port.close).toHaveBeenCalled();
    const once = port.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(1000));
    expect(port.postMessage.mock.calls.length).toBe(once);
    expect(u.getByText(T("dema.gezindi"))).toBeTruthy();
    expect(T("dema.gezindi")).not.toBe("dema.gezindi");
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.yenidenYukleEtiketi"))));
    act(() => f.frame(u).props.onLoad());
    await f.fromFrame(HAZIR);
    expect(f.channels).toHaveLength(2);
    expect(u.queryByText(T("dema.gezindi"))).toBeNull();
    u.unmount();
  });
});

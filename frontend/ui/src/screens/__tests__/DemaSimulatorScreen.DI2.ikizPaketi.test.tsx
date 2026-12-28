// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98 · sözleşme v2 §2) — Simülasyon sekmesi ikiz paketi seçimi (WEB): keşif `GET /ikiz/ikiz-paketi.json` 200 → dijital ikiz
 * (`/ikiz/index.html?dil=`) YALITILMIŞ çerçevede (`sandbox="allow-scripts"`), hedef köken "*", gelen ileti YALNIZ o çerçeve + "null" köken;
 * başlık / etiket / yükleniyor / yeniden yükle metinleri ikizinki (TR + EN katalog). Paket yoksa DEMA BİREBİR (sandbox yok, köken
 * denetimi). Keşif sonucu adres başına bellekte → sonraki açılışta doğru çerçeve hemen; yeniden yüklemede yeniden sorulur.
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
jest.mock("@/services/ikizKoprusu", () => ({
  ...jest.requireActual("@/services/ikizKoprusu"),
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

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const KOKEN = "http://192.168.1.5:8000";

describe("DI2 ikiz paketi — web", () => {
  let dinleyiciler: ((e: unknown) => void)[];
  const pencereler: { postMessage: jest.Mock }[] = [];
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
    dinleyiciler = [];
    pencereler.length = 0;
    const w = globalThis as unknown as { addEventListener?: unknown; removeEventListener?: unknown };
    w.addEventListener = jest.fn((tur: string, f: (e: unknown) => void) => {
      if (tur === "message") dinleyiciler.push(f);
    });
    w.removeEventListener = jest.fn((_t: string, f: (e: unknown) => void) => {
      dinleyiciler = dinleyiciler.filter((x) => x !== f);
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    const w = globalThis as unknown as { addEventListener?: unknown; removeEventListener?: unknown };
    delete w.addEventListener;
    delete w.removeEventListener;
  });

  const ciz = () =>
    render(<DemaSimulatorScreen />, {
      createNodeMock: (el: { type: unknown }) => {
        if (el.type !== "iframe") return null;
        const p = { postMessage: jest.fn() };
        pencereler.push(p);
        return { contentWindow: p };
      },
    });
  const cerceve = (u: ReturnType<typeof render>) => u.UNSAFE_getByType("iframe" as unknown as React.ComponentType);
  const son = () => pencereler[pencereler.length - 1];

  it("paket VAR → yalıtılmış ikiz çerçevesi, '*' hedef, yalnız 'null' köken; yeniden yükleme yeniden sorar", async () => {
    mockKesif.mockResolvedValue(true);
    const u = ciz();
    expect(cerceve(u).props.src).toMatch(/\/simulator\/index\.html\?dil=/); // ilk açılış: henüz bilinmiyor → DEMA
    await act(async () => {});
    expect(mockKesif).toHaveBeenCalledWith(KOKEN);
    const c = cerceve(u);
    expect(c.props.src).toMatch(/^http:\/\/192\.168\.1\.5:8000\/ikiz\/index\.html\?dil=/);
    expect(c.props.sandbox).toBe("allow-scripts");
    expect(c.props.title).toBe(T("dema.ikizBaslik"));
    expect(u.getByText(T("dema.ikizBaslik"))).toBeTruthy();
    expect(u.getByText(T("dema.ikizEtiketi"))).toBeTruthy();
    expect(u.getByText(T("dema.ikizYukleniyor"))).toBeTruthy();
    expect(u.queryByText(`${KOKEN}/ikiz/index.html`)).toBeNull(); // SHP-12 e: iç adres ekranda yazılmaz
    expect(T("dema.ikizBaslik")).not.toBe("dema.ikizBaslik");
    act(() => cerceve(u).props.onLoad());
    expect(son().postMessage).not.toHaveBeenCalled(); // R4-A.2: el sıkışmadan (hazir) önce ikize ileti YOK
    const hazir = JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["geometri"] });
    act(() => dinleyiciler[0]({ source: son(), origin: KOKEN, data: hazir })); // yalıtılmış çerçeve kökeni "null" olmalı
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    act(() => dinleyiciler[0]({ source: {}, origin: "null", data: hazir })); // başka pencere
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    expect(son().postMessage).not.toHaveBeenCalled(); // reddedilen hazir'lar kanal AÇMAZ
    await act(async () => dinleyiciler[0]({ source: son(), origin: "null", data: hazir }));
    // R4-A.2: tek ileti — '*' hedefle kanal + aktarılan port (yalıtılmış "null" köken hedeflenemez); sonrası porttan
    expect(son().postMessage.mock.calls).toHaveLength(1);
    expect(son().postMessage.mock.calls[0][1]).toBe("*");
    expect(JSON.parse(son().postMessage.mock.calls[0][0]).tur).toBe("pemf.ikiz.kanal");
    expect(son().postMessage.mock.calls[0][2]).toHaveLength(1);
    expect((mockCtx.alanAbone as jest.Mock).mock.calls).toEqual([[true]]);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.ikizYenidenYukle"))));
    expect(mockKesif).toHaveBeenCalledTimes(2);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]);
    u.unmount();
  });

  it("önbellek: sonraki açılışta ikiz HEMEN (DEMA sıçraması yok); paket kalktıysa DEMA'ya döner", async () => {
    mockKesif.mockResolvedValue(true);
    const u1 = ciz();
    await act(async () => {});
    u1.unmount();
    mockKesif.mockResolvedValue(false);
    const u2 = ciz();
    expect(cerceve(u2).props.src).toMatch(/\/ikiz\/index\.html/);
    await act(async () => {});
    expect(cerceve(u2).props.src).toMatch(/\/simulator\/index\.html/);
    expect(cerceve(u2).props.sandbox).toBeUndefined();
    expect(ikizKesifOnbellegi.get(KOKEN)).toBe(false);
    u2.unmount();
  });

  it("keşif DEMA yüklendikten SONRA gelirse ikiz çerçevesi YENİDEN kurulur; ikiz yüklenmeden ona ileti gitmez", async () => {
    let coz: (v: boolean) => void = () => {};
    mockKesif.mockReturnValue(new Promise<boolean>((ok) => (coz = ok)));
    const u = ciz();
    act(() => cerceve(u).props.onLoad()); // DEMA yüklendi → durum DEMA çerçevesine
    expect(son().postMessage).toHaveBeenCalled();
    await act(async () => coz(true));
    expect(pencereler).toHaveLength(2); // anahtar değişti → YENİ çerçeve (aynı öğe yeniden kullanılmaz)
    const ikizPencere = son();
    act(() => jest.advanceTimersByTime(2000));
    expect(ikizPencere.postMessage).not.toHaveBeenCalled(); // yüklenmeden (eski `yuklenen` ile) ileti YOK
    act(() => cerceve(u).props.onLoad());
    act(() => jest.advanceTimersByTime(1000));
    expect(ikizPencere.postMessage).not.toHaveBeenCalled(); // R4-A.2: yüklü ama el sıkışmadan ileti YOK
    await act(async () =>
      dinleyiciler[dinleyiciler.length - 1]({ source: ikizPencere, origin: "null", data: '{"tur":"pemf.ikiz.hazir","surum":2}' }),
    );
    expect(ikizPencere.postMessage.mock.calls[0][1]).toBe("*");
    u.unmount();
  });

  it("paket YOK → DEMA BİREBİR (başlık, sandbox yok, köken hedefi); keşif ekrandan çıkıldıktan sonra biterse durum yazılmaz", async () => {
    let coz: (v: boolean) => void = () => {};
    mockKesif.mockReturnValue(new Promise<boolean>((ok) => (coz = ok)));
    const u = ciz();
    expect(u.getByText(T("dema.yukleniyor"))).toBeTruthy();
    expect(u.getByText(T("dema.egitimEtiketi"))).toBeTruthy();
    expect(cerceve(u).props.sandbox).toBeUndefined();
    expect(cerceve(u).props.title).toBe(T("dema.baslik"));
    act(() => cerceve(u).props.onLoad());
    expect(son().postMessage.mock.calls[0][1]).toBe(KOKEN);
    u.unmount();
    await act(async () => coz(true));
    expect(ikizKesifOnbellegi.get(KOKEN)).toBe(true); // sonuç önbelleğe yine yazılır (sonraki açılış için)
  });
  it("S-DI.11 GÜVENLİK: ikiz çerçevesi GEZİNİRSE (aynı anahtarda 2. load) köprü KAPANIR — ileti gitmez, gelen yok sayılır, abonelik biter, eylem iletisi", async () => {
    mockKesif.mockResolvedValue(true);
    const u = ciz();
    await act(async () => {});
    act(() => cerceve(u).props.onLoad());
    const w = son();
    const hazir = JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["geometri"] });
    await act(async () => dinleyiciler[0]({ source: w, origin: "null", data: hazir }));
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    expect(u.queryByText(T("dema.ikizGezindi"))).toBeNull();
    act(() => cerceve(u).props.onLoad()); // çerçeve içindeki belge başka adrese gitti (sandbox çerçeve içi gezinmeyi engellemez)
    const gidenOnce = w.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(3000));
    expect(w.postMessage.mock.calls.length).toBe(gidenOnce); // '*' hedefli ileti YENİ belgeye gitmez
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]); // canlı yayın aboneliği biter
    await act(async () => dinleyiciler[dinleyiciler.length - 1]({ source: w, origin: "null", data: hazir }));
    act(() => jest.advanceTimersByTime(1000));
    expect(w.postMessage.mock.calls.length).toBe(gidenOnce); // yeni belgenin "hazır"ı köprüyü yeniden AÇMAZ
    expect(u.getByText(T("dema.ikizGezindi"))).toBeTruthy();
    expect(T("dema.ikizGezindi")).not.toBe("dema.ikizGezindi");
    // Yeniden yükle → yeni çerçeve anahtarı → köprü yeniden açılır, ileti kalkar
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.ikizYenidenYukle"))));
    act(() => cerceve(u).props.onLoad());
    expect(u.queryByText(T("dema.ikizGezindi"))).toBeNull();
    // gezinen belgenin "hazır"ı yeni çerçeveye TAŞINMAZ: yeni ikiz kendi el sıkışmasını yapmadan canlı yayına abone olunmaz ve
    // (R4-A.2) ona ileti gitmez; yeni ikiz el sıkışınca köprü açılır
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]);
    expect(son().postMessage).not.toHaveBeenCalled();
    await act(async () => dinleyiciler[dinleyiciler.length - 1]({ source: son(), origin: "null", data: hazir }));
    expect(son().postMessage).toHaveBeenCalled();
    u.unmount();
  });

  it("S-DI.11 KARŞIT: DEMA çerçevesinde (köken hedefli, aynı köken) ikinci load köprüyü KAPATMAZ — davranış BİREBİR", async () => {
    mockKesif.mockResolvedValue(false);
    const u = ciz();
    await act(async () => {});
    act(() => cerceve(u).props.onLoad());
    act(() => cerceve(u).props.onLoad());
    const w = son();
    const once = w.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(1000));
    expect(w.postMessage.mock.calls.length).toBeGreaterThan(once);
    expect(w.postMessage.mock.calls[w.postMessage.mock.calls.length - 1][1]).toBe(KOKEN);
    expect(u.queryByText(T("dema.ikizGezindi"))).toBeNull();
    u.unmount();
  });
});

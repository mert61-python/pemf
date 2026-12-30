/**
 * R4-A.2 (2.4.1 R4 mercek A · istem 120 R2; ikiz paketi ürüne girmeden ÖNCE zorunlu) — İKİZ KÖPRÜSÜ GEZİNME KİLİDİ (WEB).
 * KUSUR: kilit yalnız YENİ belgenin `load`'una bağlıydı; ikiz durum / kamera iletileri "*" hedefle pencereye gidiyordu → ele geçirilmiş ikiz
 * belgesi başka adrese gidip `load`'u askıda tutarsa (bitmeyen alt kaynak) iletileri süresiz okurdu; iletiler `hazir`dan önce de gidiyordu.
 * SÖZLEŞME: ikize el sıkışmadan (İLK `pemf.ikiz.hazir`) önce HİÇ ileti yok; `hazir`a yanıt olarak çerçeveye TEK `pemf.ikiz.kanal` + aktarılan
 * MessageChannel portu; sonraki bütün iletiler YALNIZ porttan (pencereye "*" ileti YOK); aynı çerçevede ikinci `hazir` yeni kanal AÇMAZ;
 * gezinme / yeniden yükleme / ekrandan çıkış portu KAPATIR. Y812: Studio da aynı el sıkışmayı kullanır. Yerel yol: `.native.test.tsx`.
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
import { fakePort, type FakePort } from "@/screens/__tests__/simulatorFrame";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const KOKEN = "http://192.168.1.5:8000";
const HAZIR = JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["geometri", "kamera"] });

type Kanal = { port1: FakePort; port2: { aktarilan: number } };

describe("R4-A.2 ikiz köprüsü — web MessageChannel", () => {
  let dinleyiciler: ((e: unknown) => void)[];
  const pencereler: { postMessage: jest.Mock }[] = [];
  const kanallar: Kanal[] = [];
  const g = globalThis as unknown as { addEventListener?: unknown; removeEventListener?: unknown; MessageChannel?: unknown };
  let eskiKanal: unknown;
  beforeEach(() => {
    jest.useFakeTimers();
    ikizKesifOnbellegi.clear();
    mockKesif.mockReset().mockResolvedValue(true);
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
    kanallar.length = 0;
    g.addEventListener = jest.fn((tur: string, f: (e: unknown) => void) => {
      if (tur === "message") dinleyiciler.push(f);
    });
    g.removeEventListener = jest.fn((_t: string, f: (e: unknown) => void) => {
      dinleyiciler = dinleyiciler.filter((x) => x !== f);
    });
    eskiKanal = g.MessageChannel;
    g.MessageChannel = jest.fn(() => {
      const k: Kanal = { port1: fakePort(), port2: { aktarilan: kanallar.length + 1 } };
      kanallar.push(k);
      return k;
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    delete g.addEventListener;
    delete g.removeEventListener;
    g.MessageChannel = eskiKanal;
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
  const turler = (p: { postMessage: jest.Mock }) => p.postMessage.mock.calls.map((c) => JSON.parse(c[0]).tur);
  const ilet = async (kaynak: unknown, data: string, koken = "null") =>
    act(async () => dinleyiciler[dinleyiciler.length - 1]({ source: kaynak, origin: koken, data }));
  async function ikizYuklu() {
    const u = ciz();
    await act(async () => {});
    await act(async () => fireEvent.press(u.getByRole("tab", { name: T("dema.ikizBaslik") })));
    act(() => cerceve(u).props.onLoad());
    return u;
  }

  it("KRİTİK: el sıkışmadan ÖNCE ikiz çerçevesine HİÇ ileti gitmez (yüklü + 3 sn)", async () => {
    const u = await ikizYuklu();
    act(() => jest.advanceTimersByTime(3000));
    expect(son().postMessage).not.toHaveBeenCalled();
    expect(kanallar).toHaveLength(0);
    u.unmount();
  });

  it("KRİTİK: ilk hazir → çerçeveye TEK kanal iletisi + port aktarımı; durum / v2 iletileri YALNIZ porttan, pencereye '*' ileti YOK", async () => {
    const u = await ikizYuklu();
    const w = son();
    await ilet(w, HAZIR);
    expect(kanallar).toHaveLength(1);
    expect(w.postMessage.mock.calls).toEqual([[JSON.stringify({ tur: "pemf.ikiz.kanal", surum: 2 }), "*", [kanallar[0].port2]]]);
    act(() => jest.advanceTimersByTime(1000));
    expect(turler(kanallar[0].port1)).toContain("pemf.ikiz.durum");
    expect(kanallar[0].port1.listeners.size).toBe(0); // Y812: ikizden istek kabul edilmez (yalnız Studio'nun portu dinlenir)
    expect(w.postMessage).toHaveBeenCalledTimes(1);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    u.unmount();
  });

  it("KRİTİK (R4-A.2 senaryosu): gezinen belge load'u ASKIDA tutup yeniden 'hazir' derse YENİ kanal açılmaz, pencereye ileti gitmez", async () => {
    const u = await ikizYuklu();
    const w = son();
    await ilet(w, HAZIR);
    const portaOnce = kanallar[0].port1.postMessage.mock.calls.length;
    // aynı çerçeve penceresi (WindowProxy aynı kalır) — yeni belge, ikinci `load` henüz GELMEDİ
    await ilet(w, JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["kamera", "sensor"] }));
    act(() => jest.advanceTimersByTime(2000));
    expect(kanallar).toHaveLength(1);
    expect(w.postMessage).toHaveBeenCalledTimes(1);
    expect(kanallar[0].port1.postMessage.mock.calls.length).toBeGreaterThan(portaOnce); // yalnız ilk belgenin portuna
    u.unmount();
  });

  it("gezinme (2. load) portu KAPATIR, porta ileti gitmez; yeniden yükle → yeni çerçeve yeni el sıkışma ister", async () => {
    const u = await ikizYuklu();
    const w = son();
    await ilet(w, HAZIR);
    act(() => cerceve(u).props.onLoad());
    expect(kanallar[0].port1.close).toHaveBeenCalled();
    const portaOnce = kanallar[0].port1.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(2000));
    expect(kanallar[0].port1.postMessage.mock.calls.length).toBe(portaOnce);
    expect(u.getByText(T("dema.ikizGezindi"))).toBeTruthy();
    await act(async () => fireEvent.press(u.getByLabelText(T("dema.ikizYenidenYukle"))));
    await act(async () => {});
    act(() => cerceve(u).props.onLoad());
    const yeni = son();
    expect(yeni).not.toBe(w);
    act(() => jest.advanceTimersByTime(2000));
    expect(yeni.postMessage).not.toHaveBeenCalled();
    expect(kanallar).toHaveLength(1);
    await ilet(yeni, HAZIR);
    expect(kanallar).toHaveLength(2);
    expect(yeni.postMessage.mock.calls[0][2]).toEqual([kanallar[1].port2]);
    u.unmount();
  });

  it("KARŞIT: başka çerçeve / başka köken / hazir OLMAYAN ileti kanal AÇMAZ; ekrandan çıkınca port kapanır", async () => {
    const u = await ikizYuklu();
    const w = son();
    await ilet({}, HAZIR);
    await ilet(w, HAZIR, KOKEN);
    await ilet(w, '{"tur":"pemf.ikiz.komut"}');
    expect(kanallar).toHaveLength(0);
    expect(w.postMessage).not.toHaveBeenCalled();
    await ilet(w, HAZIR);
    u.unmount();
    expect(kanallar[0].port1.close).toHaveBeenCalled();
  });

  it("Y812: Studio (paket yok) — aynı el sıkışma: yüklenince ileti yok, hazir'dan sonra yalnız porttan", async () => {
    mockKesif.mockResolvedValue(false);
    const u = ciz();
    await act(async () => {});
    act(() => cerceve(u).props.onLoad());
    act(() => jest.advanceTimersByTime(1000));
    expect(son().postMessage).not.toHaveBeenCalled();
    await ilet(son(), HAZIR);
    expect(son().postMessage).toHaveBeenCalledTimes(1);
    expect(turler(kanallar[0].port1)).toEqual(["pemf.ikiz.durum"]);
    u.unmount();
  });
});

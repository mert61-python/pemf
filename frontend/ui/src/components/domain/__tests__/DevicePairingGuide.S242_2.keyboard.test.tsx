// Author: mertaygn, cglrgrkn
/**
 * S-242.2 (saha 11-12 + tezgâh 15-12 TE-14 h — S23 Ultra, Android 16, Samsung klavye): eşleştirme rehberinde ("Cihaza bağlanın") klavye kod
 * alanını ve "Cihaza Bağlan" düğmesini ÖRTÜYORDU. Uygulama edge-to-edge (Android 11+): Modal penceresi klavyeyle daralmaz.
 * SÖZLEŞME (düzen): sayfa klavyenin üstünde kalan alanda (`KeyboardRoom`, bütün pencerelerle aynı); kod alanı odaklanınca ve klavye açıldığında (alan odaktayken) gövde SONA kaydırılır (alan + düğme görünür); alan odakta
 * değilken klavye olayı kaydırmaz; rehber kapanınca abonelik kalkar. Gerçek cihaz (adb) doğrulaması → [KOORDİNATÖR] (R5 sonrası).
 * SHP-5 (R243 E:G4b; gerçek telefonda S-242.2 YARIM — düğme klavyenin altında): klavye olayı kaydırmayı yalnız BEKLETİR — KAV'ın alt dolgusu
 * olaydan SONRA gelir; kaydırma kaydırıcının yerleşimi (dolgu onu daraltır → `onLayout`) bitince ya da yerleşim değişmezse yedek
 * zamanlayıcıyla (`YEDEK_KAYDIRMA_MS`) yapılır. Kapanış ölçütü jest DEĞİL, bağlı telefonda adb karesi (TELEFONDA-BAK-e).
 */
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/netDiag", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));

import React from "react";
import { Keyboard, ScrollView, StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";

import { DevicePairingGuide, YEDEK_KAYDIRMA_MS } from "@/components/domain/DevicePairingGuide";
import { cihazaBaglan } from "@/services/pairing";

type Dinleyici = (e?: object) => void;
let dinleyiciler: Record<string, Dinleyici[]> = {};
let kaldirilan: Record<string, number> = {};
beforeEach(() => {
  dinleyiciler = {};
  kaldirilan = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((olay: string, d: Dinleyici) => {
    (dinleyiciler[olay] ||= []).push(d);
    return { remove: () => { kaldirilan[olay] = (kaldirilan[olay] || 0) + 1; } };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const klavyeAcildi = () => act(() => (dinleyiciler.keyboardDidShow || []).forEach((d) => d()));

it("KRİTİK S-242.2: sayfa klavyenin üstünde kalan alanda; klavye kapanınca yer geri gelir", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  const room = () => StyleSheet.flatten(u.getByTestId("eslesme-rehberi-klavye").props.style).paddingBottom;
  expect(room()).toBeUndefined();
  act(() => dinleyiciler.keyboardWillShow.forEach((d) => d({ endCoordinates: { height: 336 } })));
  expect(room()).toBe(336);
  act(() => dinleyiciler.keyboardWillHide.forEach((d) => d()));
  expect(room()).toBeUndefined();
  // kod alanı ve "Cihaza Bağlan" o alanın İÇİNDE (klavye itince onlar da kalkar)
  expect(within(u.getByTestId("eslesme-rehberi-klavye")).getByTestId("eslesme-rehberi-kod")).toBeTruthy();
  expect(u.UNSAFE_getAllByType(ScrollView).length).toBeGreaterThan(0);
});

it("KRİTİK S-242.2 + SHP-5: odakta SONA kaydırılır; klavye olayı kaydırmayı BEKLETİR, kaydırıcı yerleşince (KAV dolgusu sonrası) kaydırır", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  const kaydirici = u.UNSAFE_getByType(ScrollView).instance as { scrollToEnd: jest.Mock };
  const yerles = () => fireEvent(u.getByTestId("eslesme-rehberi-kaydirici"), "layout", { nativeEvent: { layout: { height: 300 } } });
  kaydirici.scrollToEnd.mockClear();
  await klavyeAcildi();
  yerles();
  expect(kaydirici.scrollToEnd).not.toHaveBeenCalled(); // alan odakta değil
  fireEvent(u.getByTestId("eslesme-rehberi-kod"), "focus");
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(1);
  await klavyeAcildi(); // klavye odaktan SONRA açılır (Android) — dolgu henüz YOK
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(1); // SHP-5: daralmamış alana göre kaydırma YOK (eskiden burada kaydırıyordu)
  yerles(); // KAV alt dolgusu geldi → kaydırıcı daraldı
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
  expect(kaydirici.scrollToEnd).toHaveBeenLastCalledWith({ animated: true });
  yerles(); // bekleyen yoksa yerleşim kaydırmaz (kullanıcı kaydırmasını ezmez)
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
  fireEvent(u.getByTestId("eslesme-rehberi-kod"), "blur");
  await klavyeAcildi();
  yerles();
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
});

it("SHP-5: yerleşim DEĞİŞMEZSE (dolgu gerekmedi) yedek zamanlayıcı kaydırır; yerleşim önce gelirse yedek ikinci kez KAYDIRMAZ", async () => {
  jest.useFakeTimers();
  try {
    const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
    await act(async () => {});
    const kaydirici = u.UNSAFE_getByType(ScrollView).instance as { scrollToEnd: jest.Mock };
    fireEvent(u.getByTestId("eslesme-rehberi-kod"), "focus");
    kaydirici.scrollToEnd.mockClear();
    await klavyeAcildi();
    act(() => jest.advanceTimersByTime(YEDEK_KAYDIRMA_MS - 1));
    expect(kaydirici.scrollToEnd).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(1);
    await klavyeAcildi();
    fireEvent(u.getByTestId("eslesme-rehberi-kaydirici"), "layout", { nativeEvent: { layout: { height: 280 } } });
    expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
    act(() => jest.advanceTimersByTime(YEDEK_KAYDIRMA_MS));
    expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
    await klavyeAcildi(); // bekleyen kaydırma varken rehber kapanır → bekleyen + zamanlayıcı temizlenir
    u.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} neden="eslesmemis" />);
    u.rerender(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />); // yeniden açılış: eski klavyenin kaydırması TAŞINMAZ
    const yeni = u.UNSAFE_getByType(ScrollView).instance as { scrollToEnd: jest.Mock };
    yeni.scrollToEnd.mockClear();
    fireEvent(u.getByTestId("eslesme-rehberi-kaydirici"), "layout", { nativeEvent: { layout: { height: 300 } } });
    act(() => jest.advanceTimersByTime(YEDEK_KAYDIRMA_MS));
    expect(yeni.scrollToEnd).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it("KRİTİK (B1): kodun neden kabul edilmediği yazarken belirince gövde sona kayar (satır klavyenin altında kalmaz)", async () => {
  jest.useFakeTimers();
  try {
    (cihazaBaglan as jest.Mock).mockResolvedValueOnce({ durum: "kod_gecersiz" });
    const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
    await act(async () => {});
    const scroller = u.UNSAFE_getByType(ScrollView).instance as { scrollToEnd: jest.Mock };
    fireEvent.changeText(u.getByTestId("eslesme-rehberi-kod"), "YANLIS");
    scroller.scrollToEnd.mockClear();
    await act(async () => void fireEvent(u.getByTestId("eslesme-rehberi-kod"), "submitEditing"));
    expect([u.queryAllByTestId("eslesme-rehberi-hata").length, scroller.scrollToEnd.mock.calls.length]).toEqual([1, 0]); // satır henüz yerleşmedi
    act(() => jest.advanceTimersByTime(100));
    expect(scroller.scrollToEnd.mock.calls).toEqual([[{ animated: true }]]);
  } finally {
    jest.useRealTimers();
  }
});

it("S-242.2: rehber kapalıyken klavye dinlenmez; kapanınca abonelik kalkar", async () => {
  const u = render(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  expect(dinleyiciler.keyboardDidShow).toBeUndefined();
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(dinleyiciler.keyboardDidShow).toHaveLength(1);
  u.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  expect(kaldirilan.keyboardDidShow).toBe(1); // (KAV'ın kendi abonelikleri ayrı olaylarda)
});

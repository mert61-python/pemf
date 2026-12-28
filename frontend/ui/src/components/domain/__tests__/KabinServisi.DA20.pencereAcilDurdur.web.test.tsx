// Author: mertaygn, cglrgrkn
/**
 * DA-20 (G5b3c-PUI-2 / PUI-4): Kabin servisi ve Kurulum sihirbazı pencerelerinin (web) kendi ACİL DURDUR'u.
 * ÖNCE: (a) çubuk yalnız sürüş varken TAKILIYDI → sunucu "durdu" yayınlayıp teyit gelmeyince çubuk söküldüğü için teyitsiz basıştan sonra
 * ekranda kalma kuralı (D1.E04) kayboluyordu; (b) çubuk sihirbazın [Geri] [İleri] satırının ÜSTÜNE biniyordu; (c) masaüstünde kabuğun
 * çubuğuyla birlikte iki çubuk vardı. SÖZLEŞME: çubuk açık pencereyle birlikte takılı kalır (görünürlüğüne kendi karar verir), kart
 * çubuğun yüksekliği kadar kısalıp yukarı kayar, masaüstü menü kabuğunda yalnız kabuğunki çizilir.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn() }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap }) }));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));
const mockStop = jest.fn(async (): Promise<Record<string, unknown>> => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: () => mockStop() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import { Dimensions, StyleSheet, Text } from "react-native";
import { KabinKurulumSihirbazi } from "@/components/domain/KabinKurulumSihirbazi";
import { KabinServisi } from "@/components/domain/KabinServisi";

const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const MANUEL = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: false } };

const ekran = (width: number, height: number) => {
  const olcu = { width, height, scale: 1, fontScale: 1 };
  Dimensions.set({ window: olcu, screen: olcu });
};
beforeEach(() => {
  mockSnap = BOSTA;
  mockStop.mockClear();
  ekran(390, 844);
});


const ADIM = [{ anahtar: "kamera", baslik: "Kamera", aciklama: "a" }, { anahtar: "isaret", baslik: "İşaret", aciklama: "b" }];
const PENCERELER: [string, string, (acik?: boolean) => React.ReactElement][] = [
  ["Kabin servisi", "kabin-servisi", (acik = true) => <KabinServisi visible={acik} onKapat={jest.fn()}><Text>icerik</Text></KabinServisi>],
  ["Kurulum sihirbazı", "kabin-kurulum", (acik = true) => <KabinKurulumSihirbazi visible={acik} adimlar={ADIM} onKapat={jest.fn()} />],
];
const cubuk = (e: ReturnType<typeof render>) => e.queryByTestId("acil-durdur-cubugu");
const stil = (e: ReturnType<typeof render>, id: string) => StyleSheet.flatten(e.getByTestId(id).props.style) as { maxHeight?: number; paddingBottom?: number };
/** Çubuğun yerleşim olayı (onLayout) çubuğu saran kapta. */
const olcul = async (e: ReturnType<typeof render>, height: number) => { await act(async () => { fireEvent(cubuk(e)!, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } }); }); };

describe.each(PENCERELER)("DA-20 · %s", (_ad, id, pencere) => {
  it("KRİTİK (sıra): teyitsiz basış → sunucu 'durdu' yayınlar, teyit gelmez → ACİL DURDUR pencerede KALIR", async () => {
    mockSnap = MANUEL;
    mockStop.mockResolvedValue({ confirmed: false, calisiyordu: true });
    const e = render(pencere());
    await act(async () => { fireEvent.press(cubuk(e)!); });
    mockSnap = BOSTA; // backend teyitten bağımsız running:false yayınlar
    e.rerender(pencere());
    await act(async () => {});
    expect(cubuk(e)).not.toBeNull();
    // KARŞIT: teyitli basışta kalkar
    mockStop.mockResolvedValue({ confirmed: true });
    await act(async () => { fireEvent.press(cubuk(e)!); });
    expect(cubuk(e)).toBeNull();
  });

  it("KRİTİK: çubuk çizilince kart onun yüksekliği kadar kısalır ve yukarı kayar; kalkınca eski yerine döner", async () => {
    const e = render(pencere());
    const once = stil(e, id).maxHeight!;
    expect(stil(e, `${id}-perde`).paddingBottom).toBe(0);
    mockSnap = MANUEL;
    e.rerender(pencere());
    await olcul(e, 60);
    const yer = once - stil(e, id).maxHeight!;
    expect(yer).toBeGreaterThan(60); // çubuk + aradaki boşluk
    expect(stil(e, `${id}-perde`).paddingBottom).toBe(yer);
    mockSnap = BOSTA;
    e.rerender(pencere());
    await act(async () => {});
    expect(cubuk(e)).toBeNull();
    expect(stil(e, id).maxHeight).toBe(once);
    expect(stil(e, `${id}-perde`).paddingBottom).toBe(0);
  });

  it("masaüstü menü kabuğunda pencerenin ikinci çubuğu YOK (kabuğunki her pencerenin üstünde); rayda ve telefonda VAR; pencere kapalıyken YOK", async () => {
    mockSnap = MANUEL;
    ekran(1366, 768);
    const e = render(pencere());
    expect(e.queryByTestId(id)).not.toBeNull();
    expect(cubuk(e)).toBeNull();
    await act(async () => { ekran(800, 900); });
    expect(cubuk(e)).not.toBeNull();
    await act(async () => { ekran(390, 844); });
    expect(cubuk(e)).not.toBeNull();
    e.rerender(pencere(false));
    expect(cubuk(e)).toBeNull();
  });

  it("kısa (yatay telefon) ekranda çubuk kabuktaki gibi dar çizilir", async () => {
    mockSnap = MANUEL;
    ekran(844, 390);
    const e = render(pencere());
    const dar = (StyleSheet.flatten(cubuk(e)!.props.style) as { maxWidth: number }).maxWidth;
    await act(async () => { ekran(390, 844); });
    expect((StyleSheet.flatten(cubuk(e)!.props.style) as { maxWidth: number }).maxWidth).toBeGreaterThan(dar);
  });
});

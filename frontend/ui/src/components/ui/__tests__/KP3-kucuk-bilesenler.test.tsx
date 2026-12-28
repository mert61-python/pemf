/**
 * KP-3 C · küçük arayüz yapı taşlarının kapsanmayan kolları — her test bir DAVRANIŞ iddiası:
 *  - AuroraBackground: düz zemin, dokunuşu yutmaz.
 *  - MetricCard: vurgu şeridi tonun kendisi (gradyan yok); ekran okuyucu etiket + değeri tek cümlede okur.
 *  - useNetworkReachability: ağ geri gelince yeniden bağlanma 1,5 sn GECİKMELİ ve tek kez; aynı durum tekrarlanırsa yok sayılır; süre
 *    dolmadan ağ yine düşerse tetiklenmez; söküldüğünde dinleyici kaldırılır (kaldırma atsa da çökmez).
 *  - ToastProvider: görünen HATA iletisini daha düşük öncelikli (bilgi) ileti EZEMEZ, yeni hata ezer; ileti 3 sn sonra kaybolur ve
 *    ardından bilgi iletisi yeniden gösterilebilir; sağlayıcısız kullanım AÇIK hata verir.
 *  - Button: "hareketi azalt" açıkken basma küçülme animasyonu KOŞMAZ; kapalıyken yay animasyonu basma ölçeğine gider.
 * SAHTE: NetInfo (yerel modül), AccessibilityInfo hareket-azaltma ayarı.
 */
type NetDinleyici = (s: { isConnected: boolean }) => void;
const mockNet: { dinleyici?: NetDinleyici; sokuldu: number; sokmeAtar: boolean } = { sokuldu: 0, sokmeAtar: false };
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    addEventListener: (f: NetDinleyici) => {
      mockNet.dinleyici = f;
      return () => { mockNet.sokuldu += 1; if (mockNet.sokmeAtar) throw new Error("söküm düştü"); };
    },
  },
}));

import React from "react";
import { AccessibilityInfo, Animated, StyleSheet, View } from "react-native";
import { act, fireEvent, render, renderHook } from "@testing-library/react-native";
import { AuroraBackground } from "@/components/ui/AuroraBackground";
import { MetricCard } from "@/components/ui/MetricCard";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { useNetworkReachability } from "@/hooks/useNetworkReachability";
import { colors, motion } from "@/theme/tokens";

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("AuroraBackground", () => {
  it("zemin DÜZ renktir (TG2a: renkli ışıma tasarımda yok), dokunuşu yutmaz; eski `intensity` etkisizdir", () => {
    const u = render(<AuroraBackground intensity={3} />);
    const d = u.getByTestId("app-ground", { includeHiddenElements: true });
    expect(StyleSheet.flatten(d.props.style).backgroundColor).toBe(colors.background);
    expect(d.props.pointerEvents).toBe("none");
    expect(d.children).toHaveLength(0);
  });
});

describe("MetricCard", () => {
  it.each([["#abc", "#abc"], [undefined, colors.data]])("ton %s → düz vurgu şeridi %s (TG2a: gradyan yok)", (ton, beklenen) => {
    const u = render(<MetricCard label="Seans" value="12" tone={ton} />);
    const zeminler = u.UNSAFE_getAllByType(View).map((v) => StyleSheet.flatten(v.props.style)?.backgroundColor);
    expect(zeminler).toContain(beklenen);
  });
  it("ekran okuyucu etiket + değeri tek cümlede okur", () => {
    const u = render(<MetricCard label="Seans" value="12" />);
    expect(u.getByLabelText("Seans: 12")).toBeTruthy();
  });
});

describe("useNetworkReachability", () => {
  beforeEach(() => { mockNet.sokuldu = 0; mockNet.sokmeAtar = false; mockNet.dinleyici = undefined; });
  it("ağ gelince 1,5 sn sonra TEK yeniden bağlanma; aynı durum yok sayılır; süre dolmadan düşerse tetiklenmez; söküm güvenli", () => {
    jest.useFakeTimers();
    const yeniden = jest.fn();
    const h = renderHook(() => useNetworkReachability(yeniden));
    act(() => { mockNet.dinleyici!({ isConnected: true }); });
    act(() => { jest.advanceTimersByTime(1000); });
    act(() => { mockNet.dinleyici!({ isConnected: true }); }); // aynı durum tekrarı → yok sayılır (gecikmeyi UZATMAZ)
    act(() => { jest.advanceTimersByTime(499); });
    expect(yeniden).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(yeniden).toHaveBeenCalledTimes(1);
    act(() => { mockNet.dinleyici!({ isConnected: false }); });
    act(() => { mockNet.dinleyici!({ isConnected: true }); });
    act(() => { jest.advanceTimersByTime(1000); });
    act(() => { mockNet.dinleyici!({ isConnected: false }); }); // gidip geldi → bekleyen tetik iptal
    act(() => { jest.advanceTimersByTime(5000); });
    expect(yeniden).toHaveBeenCalledTimes(1);
    mockNet.sokmeAtar = true;
    expect(() => h.unmount()).not.toThrow();
    expect(mockNet.sokuldu).toBe(1);
  });
});

describe("ToastProvider", () => {
  let goster: ReturnType<typeof useToast>["showToast"];
  function Tuketici() { goster = useToast().showToast; return null; }
  const metin = (u: ReturnType<typeof render>, m: string) => u.queryByText(m);

  it("hata iletisini bilgi EZEMEZ, yeni hata ezer; 3 sn sonra kaybolur ve bilgi yeniden gösterilebilir", () => {
    jest.useFakeTimers();
    const u = render(<ToastProvider><Tuketici /></ToastProvider>);
    act(() => { goster("Bobin 3 durdurulamadı", "error"); });
    act(() => { goster("Kayıt alındı", "info"); });
    expect(metin(u, "Bobin 3 durdurulamadı")).toBeTruthy();
    expect(metin(u, "Kayıt alındı")).toBeNull();
    act(() => { goster("Bağlantı koptu", "error"); });
    expect(metin(u, "Bağlantı koptu")).toBeTruthy();
    act(() => { jest.advanceTimersByTime(3000); });
    act(() => { jest.advanceTimersByTime(1000); });
    expect(metin(u, "Bağlantı koptu")).toBeNull();
    expect(u.queryByRole("alert")).toBeNull();
    act(() => { goster("Kayıt alındı", "info"); });
    expect(metin(u, "Kayıt alındı")).toBeTruthy();
  });

  it("sağlayıcısız kullanım açık hata verir", () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useToast())).toThrow("useToast must be used within ToastProvider");
  });
});

describe("Button", () => {
  async function bas(azalt: boolean) {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(azalt);
    const yay = jest.spyOn(Animated, "spring");
    const u = render(<Button label="Başlat" onPress={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    const d = u.getByRole("button");
    act(() => { fireEvent(d, "pressIn"); });
    act(() => { fireEvent(d, "pressOut"); });
    return yay;
  }
  it("hareketi azalt açıkken basma animasyonu KOŞMAZ", async () => {
    expect(await bas(true)).not.toHaveBeenCalled();
  });
  it("kapalıyken yay animasyonu basma ölçeğine ve geri 1'e gider", async () => {
    const yay = await bas(false);
    expect(yay.mock.calls.map((c) => (c[1] as { toValue: number }).toValue)).toEqual([motion.pressScale, 1]);
  });
});

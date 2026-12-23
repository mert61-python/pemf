// Author: mertaygn, cglrgrkn
/**
 * SHP-12 a / SHP-14 l / SHP-13 g (Y551, istem 136 G5-K) — ACİL DURDUR çubuğunun YERLEŞİM propları.
 * ÖLÇÜLEN (21-12 ekran turu): masaüstünde çubuk sol altta yüzüyordu (dizüstü 1366×768'de "Çıkış Yap"ı örtüyordu); yan telefonda (800×360)
 * sol menünün alt simgelerini örtüyordu — `alignSelf: stretch` + `maxWidth` düğmeyi kabın SOLUNA yaslıyordu.
 * SÖZLEŞME (görünme koşulu, davranış ve STOP yolu DEĞİŞMEZ — Y551):
 *  1. `genislik` verilince (masaüstü: sol menünün altı) çubuk `sol`dan başlar, menü genişliğindedir, metni KESİLMEZ (iki satır).
 *  2. `sol` tek başına (ray) yalnız sol kenarı taşır; sağ kenar güvenli alanı aşmaz.
 *  3. `onYukseklik` çizilen yüksekliği bildirir, görünmezken 0 → kabuk menünün altında yer ayırır (menü ÖRTÜLMEZ).
 *  4. Prop verilmezse (telefon / profil ekranı Y221) eski yerleşim AYNEN.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { spacing } from "@/theme/tokens";

let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot, haveRealData: true }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "t",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "b",
}));

import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";

const CALISIYOR = { stm: "online", coils: [{ id: 1, running: true, connected: true }] };
const BOSTA = { stm: "online", coils: [{ id: 1, running: false, connected: true }] };

function kapsayici(dugme: { parent: unknown }) {
  let n = dugme as { parent?: unknown; props?: { style?: unknown } } | undefined;
  for (let i = 0; i < 12 && n; i++) {
    const st = StyleSheet.flatten(n.props?.style as never) as Record<string, number | string>;
    if (st && st.position === "absolute") return { dugum: n as { props: Record<string, unknown> }, stil: st };
    n = n.parent as typeof n;
  }
  throw new Error("konumlandıran kapsayıcı bulunamadı");
}

describe("SHP-12 a — masaüstü: çubuk sol menünün ALTINDA", () => {
  it("KRİTİK: `genislik` + `sol` → çubuk menü sütununda (sol kenar + genişlik), sağdan yayılmaz", () => {
    mockSnapshot = CALISIYOR;
    const u = render(<GlobalEmergencyStop sol={12} genislik={216} />);
    const { stil } = kapsayici(u.getByLabelText("Acil durdur") as never);
    expect(stil.left).toBe(12);
    expect(stil.width).toBe(216);
    expect(stil.right).toBeUndefined();
  });

  it("KRİTİK (Y222): menü altında metin KESİLMEZ — satır sınırı yok (sarar), düğme sütunu doldurur", () => {
    mockSnapshot = CALISIYOR;
    const u = render(<GlobalEmergencyStop sol={12} genislik={216} />);
    const metin = u.getByText(/ACİL DURDUR/);
    // INC-A-7 (A-G5K-7 / A-G5K-8 / A-PLT-9 · Y222): web'de `adjustsFontSizeToFit` UYGULANMAZ → 2 satır kilidi 200 px menüde (pencere 900–1023)
    // İngilizce niteleyiciyi ("(no connection)") "…" ile kesiyordu. Menü altında satır SINIRI YOK (sarar; kabuk yeri ölçülen yüksekliğe göre ayırır),
    // küçültme de yok (yalnız yerelde çalışırdı — iki yüzey farklı davranmasın).
    expect(metin.props.numberOfLines).toBeUndefined();
    expect(metin.props.adjustsFontSizeToFit).toBeFalsy();
    const dugmeStil = StyleSheet.flatten(u.getByLabelText("Acil durdur").props.style) as Record<string, unknown>;
    expect(dugmeStil.maxWidth).toBe("100%");
  });

  it("onYukseklik: görünürken çizilen yüksekliği, görünmezken 0 bildirir (kabuk menünün altında yer ayırır)", () => {
    const bildir = jest.fn();
    mockSnapshot = CALISIYOR;
    const u = render(<GlobalEmergencyStop sol={12} genislik={216} onYukseklik={bildir} />);
    const { dugum } = kapsayici(u.getByLabelText("Acil durdur") as never);
    act(() => {
      fireEvent(dugum as never, "layout", { nativeEvent: { layout: { width: 216, height: 63.4 } } });
    });
    expect(bildir).toHaveBeenLastCalledWith(64);
    mockSnapshot = BOSTA;
    u.rerender(<GlobalEmergencyStop sol={12} genislik={216} onYukseklik={bildir} />);
    expect(u.queryByLabelText("Acil durdur")).toBeNull(); // görünme koşulu DEĞİŞMEDİ
    expect(bildir).toHaveBeenLastCalledWith(0);
  });
});

describe("SHP-13 g — ray (yan telefon / tablet): çubuk menünün SAĞINDAN başlar", () => {
  it("KRİTİK: `sol` tek başına sol kenarı taşır, sağ kenar boşlukta kalır", () => {
    mockSnapshot = CALISIYOR;
    const u = render(<GlobalEmergencyStop sol={84} compact />);
    const { stil } = kapsayici(u.getByLabelText("Acil durdur") as never);
    expect(stil.left).toBe(84);
    expect(stil.right).toBe(spacing.md);
    expect(stil.width).toBeUndefined();
  });
});

describe("prop verilmezse eski yerleşim AYNEN (telefon, Y221 profil ekranı)", () => {
  it("sol = sağ = boşluk; metin satır sınırsız (INC-D-45: yüzen çubukta da sarar, Y222)", () => {
    mockSnapshot = CALISIYOR;
    const u = render(<GlobalEmergencyStop />);
    const { stil } = kapsayici(u.getByLabelText("Acil durdur") as never);
    expect(stil.left).toBe(spacing.md);
    expect(stil.right).toBe(spacing.md);
    expect(u.getByText(/ACİL DURDUR/).props.numberOfLines).toBeUndefined();
  });
});

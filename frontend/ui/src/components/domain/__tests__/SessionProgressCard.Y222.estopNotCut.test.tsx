// Author: mertaygn, cglrgrkn
/**
 * Y222 (sahip, 2026-10-30) · KRİTİK — seans kartındaki ACİL DURDUR yazısı dar ekranda KESİLMEZ
 * ============================================================================================
 * ÖLÇÜLEN: 360 × 772 telefon / Chrome cihaz kipinde (web istemcisi) kart düğmesi "🚨 EMERGEN…" gösteriyordu. Neden: metin
 * `numberOfLines={1} adjustsFontSizeToFit` idi; react-native-web `adjustsFontSizeToFit`'i UYGULAMAZ, tek satır sınırı ise
 * CSS `text-overflow: ellipsis` olur → metin üç noktayla kesilir.
 *
 * SÖZLEŞME: yazı KISALTILMAZ ("EMERGENCY STOP" / "ACİL DURDUR" aynen) ve SATIR SINIRI YOKTUR — dar ekranda iki satıra
 * iner (ortalı); basış aynı işlevi çağırır (istekler bit bit aynı — `performEmergencyStop` değişmedi). Profil ekranındaki
 * büyük ACİL DURDUR barı (`GlobalEmergencyStop`) bu sözleşmenin dışında ve DEĞİŞMEZ (Y221).
 *
 * ⚠️ MUTASYON: `numberOfLines={1}` geri gelirse 1. ve 2. vaka; `numberOfLines={2}` (satır kırpma) da KIRILIR; metin kısaltılırsa
 * (`slice` / farklı anahtar) `getByText` tam eşleşmesi KIRILIR.
 */
import React from "react";
import { Dimensions, StyleSheet, type StyleProp, type TextStyle } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const temel = {
  isActive: true,
  mode: "manual" as const,
  elapsedSec: 41,
  remainingSec: 3559,
  durationSec: 3600,
  frequencyHz: 40,
  intensityMt: 25,
  onStop: jest.fn(),
  onEmergencyStop: jest.fn(),
};

beforeEach(() => {
  // Dar telefon: Chrome cihaz kipi 360 × 772 (Şekil 2c). Bileşen genişliğe göre dal AÇMAZ — sözleşme her genişlikte aynı.
  const dar = { width: 360, height: 772, scale: 4, fontScale: 1 };
  jest.spyOn(Dimensions, "get").mockReturnValue(dar);
});

afterEach(async () => {
  jest.restoreAllMocks();
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function enYap() {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
}

type MetinProps = { numberOfLines?: number; ellipsizeMode?: string; style?: StyleProp<TextStyle> };

function kesilmez(p: MetinProps) {
  // Satır sınırı yok → react-native-web ellipsis / line-clamp üretmez; yerelde de kırpılmaz.
  expect(p.numberOfLines).toBeUndefined();
  expect(p.ellipsizeMode).toBeUndefined();
  expect(StyleSheet.flatten(p.style)?.textAlign).toBe("center");
}

it("KRİTİK (EN, 360 px): 'EMERGENCY STOP' tam metin, satır sınırı yok; basış aynı işlevi çağırır", async () => {
  await enYap();
  temel.onEmergencyStop.mockClear();
  const u = render(<SessionProgressCard {...temel} />);
  kesilmez(u.getByText("EMERGENCY STOP ALL COILS").props as MetinProps);
  fireEvent.press(u.getByLabelText("Emergency stop — stop all coils immediately"));
  expect(temel.onEmergencyStop).toHaveBeenCalledTimes(1);
});

it("KRİTİK (EN): durdurulurken 'STOPPING…' de kesilmez", async () => {
  await enYap();
  const u = render(<SessionProgressCard {...temel} stopping />);
  kesilmez(u.getByText("STOPPING…").props as MetinProps);
});

it("KRİTİK (Y871): düğmenin boyu yazı tipine bağlı değildir; en uzun sözcükten dar olmaz, telefonda payı ve yüksekliği eskisi gibi kalır", async () => {
  const button = (width: number, fontScale: number) => {
    jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 772, scale: 2, fontScale });
    const u = render(<SessionProgressCard {...temel} />);
    const style = StyleSheet.flatten(u.getByLabelText(/Acil durdurma|Emergency stop/).props.style) as { flex: number; minHeight: number; minWidth: number };
    u.unmount();
    return style;
  };
  expect(button(360, 1)).toMatchObject({ flex: 1.3, minHeight: 62 });
  // 360 px telefonda düğmenin payı 150 px'ten çoktur: en küçük en yerleşimi değiştirmez
  expect(button(360, 1).minWidth).toBeLessThan(150);
  await enYap();
  expect(button(360, 1).minWidth).toBeLessThan(150);
  // 320 px + en büyük yazı: «EMERGENCY» Verdana Bold'da yazı boyunun 6,9 katı; yazı ve iç boşluk sığar, tavanın üstündeki ayar büyütmez
  expect(button(320, 1.2).minWidth).toBeGreaterThanOrEqual(Math.ceil(6.9 * 15 * 1.2) + 2 * 4);
  expect(button(320, 2).minWidth).toBe(button(320, 1.2).minWidth);
});

it("KRİTİK (TR, 360 px): 'ACİL DURDUR' tam metin, satır sınırı yok", () => {
  const u = render(<SessionProgressCard {...temel} />);
  kesilmez(u.getByText("ACİL DURDUR TÜM BOBİNLER").props as MetinProps);
  expect(u.getByLabelText("Acil durdurma — tüm bobinleri anında durdur")).toBeTruthy();
});

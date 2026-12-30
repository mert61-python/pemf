// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 12, 91, 141, 146) — süren seansın kartı.
 * s. 91: Başlat'a basınca kartın ilk ölçümü birkaç saniye sonra gelir; bu arada kırmızıya yakın "VERİ DOĞRULANMADI" yanlış alarmdı → ilk 3 sn
 * "BAŞLIYOR". Gerçek kesinti saklanmaz: 3 sn geçtiyse, bir kez doğrulanmış veri geldiyse ya da bağlantı / kart zaten yoksa uyarı AYNEN.
 */
import React from "react";
import { StyleSheet, Text } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { colors } from "@/theme/tokens";

type Props = React.ComponentProps<typeof SessionProgressCard>;
const base: Props = {
  isActive: true, mode: "Manuel", elapsedSec: 1, remainingSec: 599, durationSec: 600, frequencyHz: 50, intensityMt: 1.5,
  onStop: () => {}, onEmergencyStop: () => {}, stale: true, awaitingFirstData: true,
};
const card = (extra: Partial<Props> = {}) => <SessionProgressCard {...base} {...extra} />;
type View = ReturnType<typeof render>;
const state = (u: View) => (["basliyor", "veriDogrulanmadi", "aktifSeans"] as const).filter((k) => u.queryByText(i18n.t(`seans.kart.${k}`)));

let windowSize: jest.SpyInstance;
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
  windowSize = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
});
afterEach(() => windowSize.mockRestore());

describe("ilk ölçüm beklenirken", () => {
  it("KRİTİK SIRA: ilk 3 sn 'başlıyor' (uyarı yok) → veri gelince 'AKTİF SEANS'", () => {
    const u = render(card());
    expect(state(u)).toEqual(["basliyor"]);
    expect(u.queryByRole("alert")).toBeNull();
    u.rerender(card({ elapsedSec: 3 }));
    expect(state(u)).toEqual(["basliyor"]);
    u.rerender(card({ elapsedSec: 3, stale: false }));
    expect(state(u)).toEqual(["aktifSeans"]);
  });

  it("KRİTİK: 3 sn geçti, veri hâlâ yok → uyarı", () => {
    const u = render(card());
    u.rerender(card({ elapsedSec: 4 }));
    expect(state(u)).toEqual(["veriDogrulanmadi"]);
    expect(u.queryByRole("alert")).not.toBeNull();
  });

  it("KRİTİK: bir kez doğrulanmış veri geldikten sonraki kesinti ilk saniyelerde de uyarıdır; YENİ seans yeniden 'başlıyor'", () => {
    const u = render(card({ stale: false }));
    u.rerender(card({ elapsedSec: 2 }));
    expect(state(u)).toEqual(["veriDogrulanmadi"]);
    u.rerender(card({ isActive: false }));
    expect(u.toJSON()).toBeNull();
    u.rerender(card({ elapsedSec: 0 }));
    expect(state(u)).toEqual(["basliyor"]);
  });

  it("KRİTİK: bağlantı ya da kart yoksa (ilk ölçüm beklenmiyor) hemen uyarı", () => {
    expect(state(render(card({ awaitingFirstData: false })))).toEqual(["veriDogrulanmadi"]);
  });

  it("'başlıyor' yeşil değildir: henüz ölçülmüş bir şey yok", () => {
    const u = render(card());
    expect(StyleSheet.flatten(u.getByText(i18n.t("seans.kart.basliyor")).props.style).color).toBe(colors.warn);
  });
});

describe("yerleşim", () => {
  const cabin = { connected: [1, 2, 3], running: [1, 2], content: "cat" as const };
  const order = (u: View) => {
    const s = JSON.stringify(u.toJSON());
    const drawn = s.indexOf('"seans-kabin"');
    return drawn < s.indexOf('"09:59"') ? "üstte" : drawn < s.indexOf('"Seansı durdur"') ? "arada" : "sonra";
  };

  it("KRİTİK (2.4.5 #8): kalan süre ve durdurma düğmeleri telefonda da kabin çiziminden önce; hasta satırı rozetin yanında", () => {
    const live = { stale: false, cabin, subject: <Text>Pamuk</Text> };
    const u = render(card(live));
    expect(order(u)).toBe("sonra");
    expect(u.getByText("Pamuk")).toBeTruthy();
    windowSize.mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
    expect(order(render(card(live)))).toBe("sonra");
  });

  it("uzun kip adı ('AI Pro · Petri Kuyu · Kuyu B5') büyük yazıda karttan taşmaz: satır kart enini aşmaz, yazı sarar", () => {
    const text = render(card({ mode: "AI Pro · Petri Kuyu · Kuyu B5" })).getByText(/Kuyu B5/);
    const row = text.parent?.parent;
    expect([StyleSheet.flatten(text.props.style).flexShrink, StyleSheet.flatten(row?.props.style).maxWidth]).toEqual([1, "100%"]);
  });

  it("kabin istenmezse çizilmez; çizimin yazıyla karşılığı var", () => {
    expect(render(card({ stale: false })).queryByTestId("seans-kabin")).toBeNull();
    expect(render(card({ stale: false, cabin })).getByLabelText("Kabin: 3 bobin bağlı, 2 bobin çalışıyor")).toBeTruthy();
    expect(render(card({ stale: false, cabin: { connected: [1] } })).getByLabelText("Kabin: 1 bobin bağlı, 0 bobin çalışıyor")).toBeTruthy();
  });

  it("KRİTİK (Y221): ACİL DURDUR telefonda en az 62 px, Durdur'dan geniş; bilgisayarda da geniş", () => {
    const styles = (u: View) => {
      const text = i18n.t("guvenlik.acilDurdur.seansKartiEtiketi");
      return [u.getByLabelText(text), u.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))].map((x) => StyleSheet.flatten(x.props.style));
    };
    const [stop, end] = styles(render(card({ stale: false })));
    expect(stop.minHeight).toBeGreaterThanOrEqual(62);
    expect(stop.flex).toBeGreaterThan(end.flex);
    expect(stop.backgroundColor).toBe(colors.stop);
    windowSize.mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
    const [wideStop, wideEnd] = styles(render(card({ stale: false })));
    expect(wideStop.flex).toBeGreaterThan(2 * wideEnd.flex);
    expect(wideStop.minHeight).toBeGreaterThanOrEqual(48);
  });
});

it("AI Pro duraklayınca süre başlığı durduğunu söyler; bağlantı bayatsa 'durdu' iddiası yazmaz", () => {
  const label = (key: string) => i18n.t(`seans.kart.${key}` as never) as string;
  const u = render(card({ stale: false, paused: true }));
  expect(u.getByText(label("kalanDurdu"))).toBeTruthy();
  u.rerender(card({ stale: true, awaitingFirstData: false, paused: true }));
  expect(u.queryByText(label("kalanDurdu"))).toBeNull();
  expect(u.getByText(label("kalanSonBilinen"))).toBeTruthy(); // BG79: bayatken süre son doğrulanan değerde durur
  expect(u.getByText(label("gecenSonBilinen"))).toBeTruthy();
});

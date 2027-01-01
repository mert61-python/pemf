/**
 * Kabin kurulum sihirbazı ADIM KABUĞU (istem 136B G5b-3b, B1 İDEAL): neredeyim (biten · şimdiki · sıradaki), adım başlığı /
 * açıklaması / durum satırı (iyi yeşil, değilse uyarı), Geri (ilk adımda pasif) / İleri / son adımda Bitir (= kapat), her açılışta 1. adım.
 * İleri hiçbir adımda KİLİTLENMEZ (eksik, adımın durum satırında söylenir). Adım yoksa pencere çizilmez.
 */
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet, Text } from "react-native";

import { CabinSetupWizard, type KurulumAdimi } from "@/components/domain/CabinSetupWizard";
import { colors } from "@/theme/tokens";

const ADIMLAR: KurulumAdimi[] = [
  { anahtar: "a", baslik: "Bir", aciklama: "birinci", durum: { metin: "tamam", iyi: true }, govde: <Text testID="govde-a">A</Text> },
  { anahtar: "b", baslik: "İki", aciklama: "ikinci", durum: { metin: "eksik", iyi: false } },
  { anahtar: "c", baslik: "Üç", aciklama: "üçüncü" },
];

let saat = 1_000_000;
beforeEach(() => { saat = 1_000_000; jest.spyOn(Date, "now").mockImplementation(() => saat); });
afterEach(() => jest.restoreAllMocks());

const adimDurumlari = (u: ReturnType<typeof render>) =>
  ADIMLAR.map((_, i) => ["done", "now", "next", "skipped"].find((d) => u.queryByTestId(`kabin-kurulum-adimlar-${i + 1}-${d}`)));

it("adım gezintisi: ilerleme işaretleri, durum renkleri, Geri / İleri / Bitir; yeniden açılınca 1. adım", () => {
  const kapat = jest.fn();
  const u = render(<CabinSetupWizard visible adimlar={ADIMLAR} onKapat={kapat} />);
  expect(adimDurumlari(u)).toEqual(["now", "next", "next"]);
  expect(u.getByTestId("govde-a")).toBeTruthy();
  expect(StyleSheet.flatten(u.getByTestId("kabin-kurulum-durum").props.style).color).toBe(colors.good);
  fireEvent.press(u.getByTestId("kabin-kurulum-geri")); // ilk adımda pasif — yer değişmez
  expect(u.getByTestId("kabin-kurulum-adim-a")).toBeTruthy();
  fireEvent.press(u.getByTestId("kabin-kurulum-ileri"));
  expect(adimDurumlari(u)).toEqual(["done", "now", "next"]);
  expect(StyleSheet.flatten(u.getByTestId("kabin-kurulum-durum").props.style).color).toBe(colors.warn);
  fireEvent.press(u.getByTestId("kabin-kurulum-ileri"));
  expect(adimDurumlari(u)).toEqual(["done", "skipped", "now"]); // durumu «eksik» olan adım geçilse de tik almaz
  expect(u.queryByTestId("kabin-kurulum-durum")).toBeNull();
  expect(u.queryByTestId("kabin-kurulum-ileri")).toBeNull();
  saat += 500;
  fireEvent.press(u.getByTestId("kabin-kurulum-bitir"));
  expect(kapat).toHaveBeenCalledTimes(1);
  u.rerender(<CabinSetupWizard visible={false} adimlar={ADIMLAR} onKapat={kapat} />);
  u.rerender(<CabinSetupWizard visible adimlar={ADIMLAR} onKapat={kapat} />);
  expect(u.queryByTestId("kabin-kurulum-adim-a")).not.toBeNull();
});

it("KRİTİK (2.4.5 çift basış): son adıma geçiren «İleri»nin ikinci basışı yerine gelen «Bitir»e gider → pencere kapanmaz; 0,5 sn sonra kapanır", () => {
  const kapat = jest.fn();
  const u = render(<CabinSetupWizard visible adimlar={ADIMLAR.slice(0, 2)} onKapat={kapat} />);
  fireEvent.press(u.getByTestId("kabin-kurulum-ileri"));
  saat += 200;
  fireEvent.press(u.getByTestId("kabin-kurulum-bitir"));
  expect(kapat).not.toHaveBeenCalled();
  expect(u.getByTestId("kabin-kurulum-adim-b")).toBeTruthy();
  saat += 400; // önceki basıştan 600 ms sonra
  fireEvent.press(u.getByTestId("kabin-kurulum-bitir"));
  expect(kapat).toHaveBeenCalledTimes(1);
});

it("KARŞIT: tek adımlı kurulumda «Bitir» beklemez", () => {
  const kapat = jest.fn();
  const u = render(<CabinSetupWizard visible adimlar={ADIMLAR.slice(0, 1)} onKapat={kapat} />);
  fireEvent.press(u.getByTestId("kabin-kurulum-bitir"));
  expect(kapat).toHaveBeenCalledTimes(1);
});

it("adım listesi kısalırsa son adıma sınırlanır; adım yoksa pencere çizilmez", () => {
  const u = render(<CabinSetupWizard visible adimlar={ADIMLAR} onKapat={() => {}} />);
  fireEvent.press(u.getByTestId("kabin-kurulum-ileri"));
  fireEvent.press(u.getByTestId("kabin-kurulum-ileri"));
  u.rerender(<CabinSetupWizard visible adimlar={ADIMLAR.slice(0, 2)} onKapat={() => {}} />);
  expect(u.getByTestId("kabin-kurulum-adim-b")).toBeTruthy();
  expect(u.getByTestId("kabin-kurulum-bitir")).toBeTruthy();
  u.rerender(<CabinSetupWizard visible adimlar={[]} onKapat={() => {}} />);
  expect(u.queryByTestId("kabin-kurulum")).toBeNull();
});

it("INC-B-25 PUI-7 (erken inceleme B:G5b-3b, Y660): 'neredeyim' satırı DEĞERSİZ progressbar değil — web'de progressbar çocukları sunumsal (adım adları okunmazdı)", () => {
  const u = render(<CabinSetupWizard visible adimlar={ADIMLAR} onKapat={jest.fn()} />);
  expect(u.UNSAFE_queryAllByProps({ accessibilityRole: "progressbar" })).toHaveLength(0);
  expect(u.getByLabelText("Kabin kurulumu · Adım 1 / 3: Bir")).toBeTruthy();
});

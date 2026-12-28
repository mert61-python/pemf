// Author: mertaygn, cglrgrkn
/**
 * INC-A-79 (4) (Y743; 2.4.2'de de var) — 360'tan dar telefonda güncelleme bandının yazısı [Güncelle] düğmesinin ÜSTÜNE biniyordu.
 * Bant darda SÜTUNDU; metin kabı `flex: 1` iken Yoga onun tabanını 0 yapar (sütunda esneyen tek çocuk) → kap 0 yükseklik, yazı düğmenin
 * üstüne taşar (ölçü: yazı altı 86, düğme üstü 40; `flex`siz 86 / 94). jest yerleşim hesaplamaz → stil sözleşmesi ölçülür.
 */
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  createDownloadResumable: jest.fn(),
  getInfoAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock("@/services/mobileUpdate", () => {
  const gercek = jest.requireActual("@/services/mobileUpdate");
  return { ...gercek, guncellemeVarMi: jest.fn(), apkIndir: jest.fn(), kurulumuBaslat: jest.fn() };
});
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));

import { render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet } from "react-native";

import { MobileUpdateBanner } from "@/components/domain/MobileUpdateBanner";
import { guncellemeVarMi, _atlamayiSifirla, _indirmeyiSifirla } from "@/services/mobileUpdate";

const SURUM = { version: "2.5.0", versionCode: 31, url: "https://github.com/o/r/releases/download/t/PEMF_Vet_Mobil.apk", sha256: "b".repeat(64), size: 1000 };
const eskiOS = Platform.OS;
let casus: jest.SpyInstance;
const pencere = (width: number) => casus.mockReturnValue({ width, height: 740, scale: 1, fontScale: 1 });

beforeEach(() => {
  _atlamayiSifirla();
  _indirmeyiSifirla();
  (Platform as { OS: string }).OS = "android";
  (guncellemeVarMi as jest.Mock).mockResolvedValue({ varMi: true, surum: SURUM });
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
  casus = jest.spyOn(require("react-native"), "useWindowDimensions");
});
afterEach(() => {
  casus.mockRestore();
  (Platform as { OS: string }).OS = eskiOS;
});

type Dugum = { props: { style?: unknown; testID?: string }; children: Dugum[] };
const olc = async (u: ReturnType<typeof render>) => {
  await waitFor(() => expect(u.queryByTestId("guncelleme-bandi")).not.toBeNull());
  const bant = u.getByTestId("guncelleme-bandi") as unknown as Dugum;
  const stil = (d: Dugum) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;
  return { bant: stil(bant), metin: stil(bant.children[0]) };
};

// Şerit ortak parça oldu (`Notice`): sütun yerine sığmayınca alt satıra inen satır. Yazının en az eni olduğundan 0'a ezilemez,
// satırda olduğundan yüksekliği kendi içeriğidir → düğme yazının üstüne binmez.
it.each([320, 359, 360, 412, 1366])("KRİTİK: %i px'te düğme sığmazsa alta iner, yazı kabı en az enini ve yüksekliğini tutar", async (en) => {
  pencere(en);
  const { bant, metin } = await olc(render(<MobileUpdateBanner />));
  expect(bant).toMatchObject({ flexDirection: "row", flexWrap: "wrap", alignItems: "center" });
  expect(metin.minWidth).toBeGreaterThanOrEqual(180);
  expect([metin.height, metin.maxHeight]).toEqual([undefined, undefined]);
});

it("SIRA: bant açıkken ekran SONRADAN daralır → yerleşim aynı kural (düğme alta iner)", async () => {
  pencere(412);
  const u = render(<MobileUpdateBanner />);
  await olc(u);
  pencere(340);
  u.rerender(<MobileUpdateBanner />);
  expect((await olc(u)).bant.flexWrap).toBe("wrap");
});

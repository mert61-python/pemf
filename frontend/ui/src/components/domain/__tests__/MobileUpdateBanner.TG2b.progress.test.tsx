// Author: mertaygn, cglrgrkn
/** Güncelleme bandı indirirken: yüzde, MB ve ölçülebildiyse kalan süre yazar; "Güncelle" ve kapatma düğmesi çekilir (ikinci indirme başlatılamaz). */
const mockFlow = { oran: null as number | null, eta: "", hata: "", bilgi: "", kurulumAcildi: false, paketHazir: false, guncelle: jest.fn() };
jest.mock("@/hooks/useApkGuncelleme", () => ({ useApkGuncelleme: () => mockFlow }));
jest.mock("@/services/mobileUpdate", () => ({
  atlandiMi: () => false, surumNotu: () => "",
  guncellemeVarMi: jest.fn(async () => ({ varMi: true, surum: { version: "2.5.0", versionCode: 31, url: "", sha256: "", size: 128_000_000 } })),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));

import React from "react";
import { Platform } from "react-native";
import { render, waitFor } from "@testing-library/react-native";
import { MobileUpdateBanner } from "@/components/domain/MobileUpdateBanner";

const os = Platform.OS;
beforeEach(() => { (Platform as { OS: string }).OS = "android"; });
afterEach(() => { (Platform as { OS: string }).OS = os; Object.assign(mockFlow, { oran: null, eta: "" }); });

it.each([["~3 dk 20 sn kaldı", /%25.*32.*128 MB.* · ~3 dk 20 sn kaldı/], ["", /%25.*32.*128 MB(?!.* · )/]])("kalan süre '%s'", async (eta, text) => {
  Object.assign(mockFlow, { oran: 0.25, eta });
  const u = render(<MobileUpdateBanner />);
  await waitFor(() => expect(u.getByText(text)).toBeTruthy());
  expect(u.queryAllByRole("button")).toHaveLength(0);
  Object.assign(mockFlow, { oran: null });
  u.rerender(<MobileUpdateBanner />);
  expect(u.queryAllByRole("button").length).toBeGreaterThan(0);
});

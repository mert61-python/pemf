// Author: mertaygn, cglrgrkn
/**
 * GK6b YENİ-B1 — "E-posta hesapları" penceresinde adrese 207 px kalıyor, 21 harflik adresin son harfi alt satıra düşüyordu ("…invali / d").
 * SÖZLEŞME: satırın yeri önce adresindir: sığmazsa "Çıkış", yetmezse "Etkin" / "Geç" alta iner; adres tek başına da sığmazsa @'ten sonra
 * bölünür. Ekran okuyucu adresi bölünmemiş okur; "Geç" yazısı satırın kendi dokunma alanında kalır.
 * Telefonda (390 px, S14) aynı adres üç satıra bölünüyordu ("hekim@e / xample.i / nvalid") → sözleşme iki boyda da sınanır.
 * GERÇEK: AccountMenu, ListRow. Yerleşimin kendisi gerçek tarayıcıda ölçülür (jest yerleşim yapmaz): 390 px'te adres tek satır, Çıkış altta.
 */
const mockGec = jest.fn(async () => ({ ok: true }));
const LONG = "cok.uzun.bir.kullanici.adi@veteriner-klinigi-ankara.example.com";
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "hekim@example.invalid" }, hesaplar: ["hekim@example.invalid", LONG], hesabaGec: mockGec, hesaptanCik: jest.fn(), hesapEkle: jest.fn() }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: null }, donanimBelirsiz: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null }));
jest.mock("@/services/apiClient", () => ({ platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: {} },
  oturumDeposu: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { AccountMenu } from "@/components/domain/AccountMenu";
import { fillWrapRow } from "@/theme/layout";

type Box = { flexBasis?: unknown; flexGrow?: number; flexShrink?: number; flexWrap?: string; minWidth?: number; marginLeft?: unknown };
const css = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as never) as Box;
const row = (email: string) => within(screen.getByTestId(`hesap-satiri-${email}`));

const windowSize = (width: number, height: number) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });

describe.each([["bilgisayar", 1366, 768], ["telefon", 390, 844]] as const)("%s (%i px)", (_name, width, height) => {
beforeEach(() => { windowSize(width, height); render(<AccountMenu visible onClose={jest.fn()} onTumundenCik={jest.fn()} />); });
afterEach(() => jest.restoreAllMocks());

it("KRİTİK: adres yalnız @'ten sonra bölünebilir; ekran okuyucu ve geçiş bölünmemiş adresi kullanır", async () => {
  expect(row(LONG).getByText("cok.uzun.bir.kullanici.adi@\u200Bveteriner-klinigi-ankara.example.com")).toBeTruthy();
  expect(row(LONG).queryByText(LONG)).toBeNull();
  const line = row(LONG).getByLabelText(i18n.t("hesap.menu.hesabaGecEtiketi", { e: LONG }));
  // "Geç" yazısı satırın dokunma alanındadır: yazıya basan da geçer.
  expect(within(line).getByText(i18n.t("hesap.menu.gec"))).toBeTruthy();
  await act(async () => { fireEvent.press(line); });
  expect(mockGec).toHaveBeenCalledWith(LONG);
});

it("KRİTİK: satır enini adresten alır → Çıkış, sonra Etkin alta iner; adres sıkışmaz", () => {
  const line = row("hekim@example.invalid").getByLabelText(i18n.t("hesap.menu.etkinHesapEtiketi", { e: "hekim@example.invalid" }));
  expect(css(line)).toMatchObject(fillWrapRow());
  expect(css(line).flexShrink).toBeUndefined(); // 2.4.5: küçülebilen tek öğe telefonda ezilir (`fillWrapRow`)
  const badge = within(line).getByText(i18n.t("hesap.menu.etkin"));
  let body = badge.parent;
  while (body && css(body)?.flexWrap !== "wrap") body = body.parent;
  expect(css(body!)).toMatchObject({ ...fillWrapRow(), flexShrink: 1, flexWrap: "wrap" });
  expect(css(within(body!).getByText(/^hekim@/).parent!.parent!)).toMatchObject(fillWrapRow());
  expect(within(body!).getByText(/^hekim@/)).toBeTruthy();
  // Çıkış'ın alta inebilmesi için satırın kendisi de sarar; adres kısaltılmaz.
  let outer = line.parent;
  while (outer && css(outer)?.flexWrap === undefined) outer = outer.parent;
  expect(css(outer!).flexWrap).toBe("wrap");
  expect(within(body!).getByText(/^hekim@/).props.numberOfLines).toBeUndefined();
});
});

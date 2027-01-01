// Author: mertaygn, cglrgrkn
/** DA-57 — cihaza BAĞLIYKEN başka cihaza geçiş: rehber "bulunamadı / yeniden dene" demez, yalnız kod ister; internet yoksa nedeni o söyler. */
const mockPair = jest.fn();
jest.mock("@/services/pairing", () => ({ ...jest.requireActual("@/services/pairing"), cihazaBaglan: (...a: unknown[]) => mockPair(...a) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: true }) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/services/netDiag", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), hazirlikSaatiniSifirla: jest.fn(), taniMesaji: () => null }));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

/** Kodun neden kabul edilmediği: kutunun altındaki satır. */
const failure = (u: ReturnType<typeof render>) => within(u.getByTestId("eslesme-rehberi-hata")).UNSAFE_getByType(Text).props.children;
const submit = async (neden?: "change") => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden={neden} />);
  await act(async () => {});
  await act(async () => void fireEvent.changeText(u.getByTestId("eslesme-rehberi-kod"), "n3w8k0dx"));
  await act(async () => void fireEvent(u.getByTestId("eslesme-rehberi-kod"), "submitEditing"));
  return u;
};

it("KRİTİK: başlık ve giriş geçişi anlatır; aynı Wi-Fi kutusu ve ayraç yok; internetsizken neden kod değil internet", async () => {
  mockPair.mockResolvedValue({ durum: "kod_gecersiz", cloudDown: true });
  const u = await submit("change");
  expect(u.getByText("Başka cihaza bağlan")).toBeTruthy();
  expect(u.getByTestId("eslesme-rehberi-giris").props.children).toBe(
    "Geçmek istediğiniz cihazın ekranındaki kodu girin. Yeni cihaz kabul edene kadar şimdiki bağlantınız değişmez.");
  // Sayıyla: düğümün kendisi karşılaştırılırsa test düşerken jest bütün ağacı yazdırmaya çalışıp takılıyor.
  expect(["eslesme-rehberi-ayni-wifi", "eslesme-rehberi-ayirac"].map((id) => u.queryAllByTestId(id).length)).toEqual([0, 0]);
  expect(mockPair).toHaveBeenCalledWith("N3W8K0DX");
  expect(failure(u)).toBe(
    "Bu kod bağlı olduğunuz cihazın değil. Başka bir cihazın koduysa telefonu internete bağlayıp yeniden deneyin; değilse o cihazın ekranındaki yeni kodu girin.");
});

it("KARŞIT: internet varken ya da olağan eşleştirmede neden kod", async () => {
  mockPair.mockResolvedValue({ durum: "kod_gecersiz" });
  const first = await submit("change");
  expect(failure(first)).toBe("Kod geçersiz; bilgisayarın ekranındaki yeni kodu girin.");
  first.unmount();
  mockPair.mockResolvedValue({ durum: "kod_gecersiz", cloudDown: true });
  const u = await submit();
  expect(failure(u)).toBe("Kod geçersiz; bilgisayarın ekranındaki yeni kodu girin.");
  expect(mockToast).not.toHaveBeenCalled(); // B1: balon kutuyu örtüyor, bağlandıktan sonra da ekranda kalıyordu
  expect(u.getByTestId("eslesme-rehberi-ayni-wifi")).toBeTruthy();
});

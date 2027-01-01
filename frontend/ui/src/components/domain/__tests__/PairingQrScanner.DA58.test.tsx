// Author: mertaygn, cglrgrkn
/**
 * DA-58 (sahip Y771 (4)) — telefon eşleştirme kodunu kamerayla okur; elle yazma KALIR.
 * GERÇEK: `DevicePairingGuide`, `PairingQrScanner`, `PermitBox`, `pairingQr`; SAHTE: kamera modülü, `cihazaBaglan`, ağ tanısı.
 */
let mockPermission: { granted: boolean } | null = { granted: true };
const mockRequest = jest.fn();
jest.mock("expo-camera", () => {
  const R = require("react");
  const { View } = require("react-native");
  return { CameraView: (p: object) => R.createElement(View, p), useCameraPermissions: () => [mockPermission, mockRequest] };
});
const mockPair = jest.fn();
jest.mock("@/services/pairing", () => ({ ...jest.requireActual("@/services/pairing"), cihazaBaglan: (...a: unknown[]) => mockPair(...a) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/services/netDiag", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), hazirlikSaatiniSifirla: jest.fn(), taniMesaji: () => null }));

import React from "react";
import { Linking, Modal, Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { PairingQrScanner } from "@/components/domain/PairingQrScanner";

const OS = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  mockPermission = { granted: true };
  mockPair.mockResolvedValue({ durum: "kod_gecersiz" });
});
afterEach(() => { Platform.OS = OS; jest.restoreAllMocks(); });

const open = async () => {
  const onClose = jest.fn();
  const u = render(<DevicePairingGuide visible onClose={onClose} />);
  await act(async () => {});
  return { ...u, onClose };
};
/** `Button` aynı etikete 400 ms içinde ikinci dokunuşu yutar → dokunuşlar arası gerçek süre. */
let clock = 1_000_000;
const press = (u: { getByText: (s: string) => unknown }, label: string) => act(async () => {
  clock += 1000;
  fireEvent.press(u.getByText(label) as never);
});
const camera = (u: { getByTestId: (id: string) => { props: Record<string, never> } }) => u.getByTestId("eslesme-karekod-kamera").props as unknown as {
  onBarcodeScanned: (e: { data: string }) => void; barcodeScannerSettings: unknown; facing: string };

it("KRİTİK: karekod okununca kod yazılır, HEMEN eşleştirilir ve kamera kapanır — aynı kare defalarca bildirilse de BİR istek", async () => {
  const u = await open();
  expect(u.queryByTestId("eslesme-karekod-kamera")).toBeNull();
  await press(u, "Karekodu okut");
  const { onBarcodeScanned, barcodeScannerSettings, facing } = camera(u as never);
  expect([barcodeScannerSettings, facing]).toEqual([{ barcodeTypes: ["qr"] }, "back"]);
  await act(async () => { for (let i = 0; i < 5; i++) onBarcodeScanned({ data: "PEMFVET:K7M2Q9XA" }); });
  expect(mockPair.mock.calls).toEqual([["K7M2Q9XA"]]);
  expect(u.queryByTestId("eslesme-karekod-kamera")).toBeNull();
  expect(u.getByTestId("eslesme-rehberi-kod").props.value).toBe("K7M2Q9XA");
  expect(u.getByText("Kod geçersiz; bilgisayarın ekranındaki yeni kodu girin.")).toBeTruthy(); // B1: kutunun altında
  expect(mockToast).not.toHaveBeenCalled();
  await press(u, "Karekodu okut"); // ret → yeniden okutulabilir
  await act(async () => camera(u as never).onBarcodeScanned({ data: "PEMFVET:N3W8K0DX" }));
  expect(mockPair).toHaveBeenLastCalledWith("N3W8K0DX");
});

it("başka karekod (cihaz Wi-Fi'si) istek GÖNDERMEZ, hangisinin okutulacağını söyler; doğrusu gelince söz kalkar", async () => {
  const u = await open();
  await press(u, "Karekodu okut");
  const hint = () => u.getByTestId("eslesme-karekod-yonerge").props.children;
  expect(hint()).toBe("Kamerayı bilgisayarın ekranındaki karekoda tutun.");
  await act(async () => camera(u as never).onBarcodeScanned({ data: "WIFI:T:WPA;S:PEMF-Gateway;P:x;;" }));
  expect(hint()).toBe("Bu, eşleştirme karekodu değil. Bilgisayarda Ayarlar › Telefonlar altındaki karekodu okutun.");
  expect(mockPair).not.toHaveBeenCalled();
  await press(u, "Kamerayı kapat");
  await press(u, "Karekodu okut");
  expect(hint()).toBe("Kamerayı bilgisayarın ekranındaki karekoda tutun.");
});

it("KRİTİK: izin reddedilirse kamera açılmaz, kalıcı kutu + 'Telefon ayarlarını aç'; elle kod girişi durur; izin verilince kutu kalkar", async () => {
  mockPermission = null; // izin durumu henüz okunmadı → sorulur
  mockRequest.mockResolvedValue({ granted: false });
  const settings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
  const u = await open();
  await press(u, "Karekodu okut");
  expect(u.queryByTestId("eslesme-karekod-kamera")).toBeNull();
  await press(u, "Telefon ayarlarını aç");
  expect(settings).toHaveBeenCalledTimes(1);
  expect(u.getByTestId("eslesme-rehberi-kod")).toBeTruthy();
  mockRequest.mockResolvedValue({ granted: true });
  await press(u, "Karekodu okut");
  expect(u.getByTestId("eslesme-karekod-kamera")).toBeTruthy();
  await press(u, "Kamerayı kapat");
  expect(u.queryByTestId("izin-kutusu")).toBeNull();
});

it("geri tuşu önce kamerayı, sonra rehberi kapatır; kapanıp açılan rehber kamerayla AÇILMAZ", async () => {
  const u = await open();
  const back = () => act(async () => u.UNSAFE_getByType(Modal).props.onRequestClose());
  await press(u, "Karekodu okut");
  await back();
  expect([u.queryByTestId("eslesme-karekod-kamera"), u.onClose.mock.calls.length]).toEqual([null, 0]);
  await back();
  expect(u.onClose).toHaveBeenCalledTimes(1);
  await press(u, "Karekodu okut");
  u.rerender(<DevicePairingGuide visible={false} onClose={u.onClose} />);
  u.rerender(<DevicePairingGuide visible onClose={u.onClose} />);
  await act(async () => {});
  expect(u.queryByTestId("eslesme-karekod-kamera")).toBeNull();
});

it("KARŞIT: tarayıcıda karekod düğmesi yok (klinik ağında tarayıcı kamera açamaz); kod girişi durur", async () => {
  Platform.OS = "web";
  const u = await open();
  expect(u.queryByText("Karekodu okut")).toBeNull();
  expect(u.getByTestId("eslesme-rehberi-kod")).toBeTruthy();
});

it("tarayıcıda karekod okuma düğmesi çizilmez (kamera kodu yalnız telefonda)", async () => {
  Platform.OS = "web";
  const u = await open();
  expect(u.queryByText("Karekodu okut") !== null).toBe(false);
  expect(u.getByTestId("eslesme-rehberi-kod")).toBeTruthy();
});

it("okuyucu tarayıcıda kendi başına da hiçbir şey çizmez", () => {
  Platform.OS = "web";
  expect(render(<PairingQrScanner open onOpenChange={jest.fn()} onCode={jest.fn()} disabled={false} />).toJSON()).toBeNull();
});

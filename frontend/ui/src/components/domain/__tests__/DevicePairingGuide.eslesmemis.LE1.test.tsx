// Author: mertaygn, cglrgrkn
/**
 * LE1 (istem 68 · Y329) — rehber "eşleştirilmemiş" nedeniyle açıldığında giriş metni NEDENİ ve EYLEMİ söyler (cihaz bulundu; bu telefon
 * eşleştirilmemiş → cihaz ekranındaki kodu girin; ACİL DURDUR eşleştirmesiz çalışır). Aynı Wi-Fi notu artık "kod gerekmez" DEMEZ
 * (yanıltıcıydı: LAN eşleştirmesiz anahtar vermiyor). Nedensiz açılış eski "cihaz bulunamadı" metnini korur.
 */
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));

import React from "react";
import { act, render } from "@testing-library/react-native";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

it("KRITIK: neden eslesmemis → giriş metni eylem söyler, 'kod gerekmez' yanıltması YOK", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(u.getByText(/Bu cihaz eşleştirilmemiş — cihaz ekranındaki eşleştirme kodunu/)).toBeTruthy();
  expect(u.getByText(/ACİL DURDUR eşleştirmesiz de çalışır/)).toBeTruthy();
  expect(u.queryByText(/kod hiç gerekmez/)).toBeNull();
  expect(u.getByText(/bir kez kod gerekir/)).toBeTruthy();
});

it("KARSIT: nedensiz açılış eski 'cihaz bulunamadı' metnini korur", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText(/Cihaz bulunamadı/)).toBeTruthy();
  expect(u.queryByText(/Bu cihaz eşleştirilmemiş/)).toBeNull();
});

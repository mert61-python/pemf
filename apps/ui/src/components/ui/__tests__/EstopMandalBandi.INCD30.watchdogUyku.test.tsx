// Author: mertaygn, cglrgrkn
/**
 * INC-D-30 (erken inceleme D:G2a, G2a-UI-2) — kartın watchdog'u (bilgisayardan sinyal gelmedi) mandal kurduğunda bant YANLIŞ EYLEM
 * söylemesin. Seans sürerken bilgisayar uyuyunca / donunca kart güvenlik zaman aşımıyla durur; bildirim "bilgisayar uykuya geçti" der
 * (SHP-21) ama bant "STM32 watchdog zaman aşımı · USB kablosunu kontrol edin." diyordu → operatör kabloyla uğraşıyordu.
 * Artık neden sade dilde ve nedenleri sayar; eylem uyku ayarı + kablo. Bağlantı KOPUŞU (stm_disconnected) kablo eylemini AYNEN korur.
 */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(), platformConfirm: jest.fn(), platformAlert: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot }) }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { EstopMandalBandi, mandalEylemi, mandalNedeni } from "@/components/ui/EstopMandalBandi";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("KRITIK INC-D-30: watchdog nedeni sade dilde, uykuyu / donmayı / kabloyu sayar; eylem uyku ayarı + kablo (yalnız kablo DEĞİL)", () => {
  expect(mandalNedeni("stm_watchdog_timeout")).toBe(
    "cihaz kartı bilgisayardan sinyal alamadı (bilgisayar uykuya geçmiş, donmuş ya da USB kablosu çıkmış olabilir)",
  );
  expect(mandalEylemi("stm_watchdog_timeout")).toBe("Bilgisayarın uyku ayarını ve USB kablosunu kontrol edin.");
  expect(mandalEylemi("onceki_oturum:stm_watchdog_timeout")).toBe("Bilgisayarın uyku ayarını ve USB kablosunu kontrol edin.");
  // KARŞIT: bağlantı KOPUŞU kablo eylemini korur (uyku söylenmez)
  expect(mandalEylemi("stm_disconnected")).toBe("USB kablosunu kontrol edin.");
  // bant: neden + eylem birlikte, "STM32 watchdog" iç terimi YOK
  mockSnapshot = { coils: [], activeTreatment: { isActive: false }, estopMandali: { aktif: true, neden: "stm_watchdog_timeout" } };
  const metin = String(render(<EstopMandalBandi />).getByText(/^Neden:/).props.children);
  expect(metin).toContain("bilgisayar uykuya geçmiş");
  expect(metin).toContain("Bilgisayarın uyku ayarını ve USB kablosunu kontrol edin.");
  expect(metin).not.toContain("watchdog");
});

it("KRITIK INC-D-30: İngilizce aynı anlam", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  expect(mandalNedeni("stm_watchdog_timeout")).toBe(
    "the device board stopped getting a signal from the computer (the computer may have gone to sleep or frozen, or the USB cable may be unplugged)",
  );
  expect(mandalEylemi("stm_watchdog_timeout")).toBe("Check the computer's sleep setting and the USB cable.");
  expect(mandalEylemi("stm_disconnected")).toBe("Check the USB cable.");
});

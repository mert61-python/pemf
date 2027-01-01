// Author: mertaygn, cglrgrkn
/**
 * I18NI-A2.9 KALICI KAPI (14-I18N-INCELEME): ACİL DURDUR düğmesinin etiketi seans AKTİF ama
 * çalışan bobin yokken de (başlatma / duraklama arası) bobin çalışırkenki ADIN AYNISIDIR (göz bulgusu R1-7 / R2-14) ve başka bir dalın
 * metni ("DURDURULUYOR…", "bağlantı yok", "cihaz durduğunu bildirmedi") değildir.
 * Koşum: bash $SP/ky.sh jest --runTestsByPath src/components/ui/__tests__/GlobalEmergencyStop.I18NI.labelNoNumber.critical.test.tsx
 * INC-D-50 (3) (Y665, R4a8-T-2): yokluk deseni ELLE yazılmış metin parçalarıydı (`TÜM BOBİNLERİ|teyitsiz`) — UX-023 / UX-011 yeniden
 * adlandırmalarından sonra iki seçenek hiçbir metne uymuyordu. Yokluk artık YANLIŞ dalların kritik metinlerinden (`kritikMetin`, iki dil)
 * TÜRETİLİR: metin değişince kapı kendiliğinden güncel kalır.
 */
let mockRunning = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [{ running: mockRunning }, { running: false }], activeTreatment: { isActive: true } } }),
}));
jest.mock("@/hooks/useStmUnknown", () => ({ useStmUnknown: () => false }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: async () => ({ confirmed: true, kartReddetti: false }) }));
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/TopLayer", () => ({ TopLayer: ({ children }: { children: unknown }) => children }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";
import { kritikMetin } from "@/i18n/critical";

const depo = { setItem: async () => undefined };

/** Olağan dalda ÇİZİLMEMESİ gereken öteki kritik etiketler — o anki dilin kritik metinleri. */
function yanlisEtiketlerYok(u: ReturnType<typeof render>) {
  const yanlis = [
    kritikMetin("guvenlik.acilDurdur.durduruluyor"),
    kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz"),
    kritikMetin("guvenlik.acilDurdur.dugmeBaglantiYok"),
  ];
  expect(new Set(yanlis).size).toBe(3); // hepsi gerçek, birbirinden farklı metin (kör kapı olmasın)
  for (const m of yanlis) expect(u.queryByText(m)).toBeNull();
}

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it.each([false, true])("KRİTİK TR (bayrak kapalı): seans aktif, bobin çalışıyor=%s → aynı ad, sayı yok", (running) => {
  mockRunning = running;
  const u = render(<GlobalEmergencyStop />);
  yanlisEtiketlerYok(u);
  expect(u.queryByText("ACİL DURDUR — TÜM BOBİNLER")).toBeTruthy();
});

it.each([false, true])("KRİTİK EN (bayrak açık): seans aktif, bobin çalışıyor=%s → aynı ad, sayı yok", async (running) => {
  mockRunning = running;
  __bayrakTestiAyarla(true);
  const u = render(<GlobalEmergencyStop />);
  await act(async () => {
    await dilSec("en", depo);
  });
  yanlisEtiketlerYok(u);
  expect(u.queryByText("EMERGENCY STOP — ALL COILS")).toBeTruthy();
});

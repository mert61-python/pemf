// Author: mertaygn, cglrgrkn
/**
 * I18NI-A2.9 KALICI KAPI (14-I18N-INCELEME): ACİL DURDUR düğmesinin SAYISIZ etiketi
 * (seans AKTİF ama çalışan bobin yok — başlatma / duraklama arası; düğme bu hâlde "🚨 ACİL DURDUR" der) hiçbir testte pinli değil. Ölçüldü: GES'in boşta dalı `kritikMetin("…dugme")`
 * yerine BAŞKA bir geçerli kritik anahtarı (`…tumBobinlerDugme`, `…durduruluyor` "🚨 DURDURULUYOR…") gösterse GES'in 9 jest dosyası
 * (34 test) + I18N0.kritik (4) + K-3 + K-5 + test_estop_erisimi YEŞİL kalıyor.
 * Koşum: bash $SP/ky.sh jest --runTestsByPath src/components/ui/__tests__/GlobalEmergencyStop.I18NI.labelNoNumber.critical.test.tsx
 * INC-D-50 (3) (Y665, R4a8-T-2): yokluk deseni ELLE yazılmış metin parçalarıydı (`TÜM BOBİNLERİ|teyitsiz`) — UX-023 / UX-011 yeniden
 * adlandırmalarından sonra iki seçenek hiçbir metne uymuyordu. Yokluk artık YANLIŞ dalların kritik metinlerinden (`kritikMetin`, iki dil)
 * TÜRETİLİR: metin değişince kapı kendiliğinden güncel kalır.
 */
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [{ running: false }, { running: false }], activeTreatment: { isActive: true } } }),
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

/** Boşta (sayısız) dalda ÇİZİLMEMESİ gereken öteki kritik etiketler — o anki dilin kritik metinleri. */
function yanlisEtiketlerYok(u: ReturnType<typeof render>) {
  const yanlis = [
    kritikMetin("guvenlik.acilDurdur.durduruluyor"),
    kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme"),
    kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz"),
    kritikMetin("guvenlik.acilDurdur.dugmeBaglantiYok"),
    kritikMetin("guvenlik.acilDurdur.dugmeBobin", { count: 2 }),
  ];
  expect(new Set(yanlis).size).toBe(5); // hepsi gerçek, birbirinden farklı metin (kör kapı olmasın)
  for (const m of yanlis) expect(u.queryByText(m)).toBeNull();
}

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("TR (bayrak kapalı) SAYISIZ (seans aktif, 0 bobin): '🚨 ACİL DURDUR' — göç öncesi düz metinle BAYT BAYT aynı", () => {
  const u = render(<GlobalEmergencyStop />);
  yanlisEtiketlerYok(u);
  expect(u.queryByText("🚨 ACİL DURDUR")).toBeTruthy();
});

it("EN (bayrak açık) SAYISIZ (seans aktif, 0 bobin): '🚨 EMERGENCY STOP' (sayı / durum eki YOK)", async () => {
  __bayrakTestiAyarla(true);
  const u = render(<GlobalEmergencyStop />);
  await act(async () => {
    await dilSec("en", depo);
  });
  yanlisEtiketlerYok(u);
  expect(u.queryByText("🚨 EMERGENCY STOP")).toBeTruthy();
});

// Author: mertaygn, cglrgrkn
/**
 * CRASH-GUARD zinciri — bu denetimde bulunan üç ekran çökmesinin KÖKÜ tek satırdı:
 * `parseJsonSafe` boş 2xx gövdesinde ÇAĞIRANIN fallback'i yerine sabit `{}` dönüyordu.
 * Sonuç: `apiGet<T[]|null>(..., null)` → `null` değil `{}` alıyor, `data !== null` kapısını
 * geçiyor ve `.filter`/`.map` TypeError atıyordu.
 *
 * En ağır sonuç Ana Ekran'daydı: `snapshot.activeTreatment.isActive` patlayınca ErrorBoundary
 * devreye giriyor ve ACİL DURDUR butonu O EKRANDA olduğu için donanım çalışırken durdurma
 * kontrolü ekrandan KAYBOLUYORDU. Bu testler o zincirin her halkasını kilitler.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));

let mockSnap: any;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live",
    haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(),
    refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));

import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";

const mockApiGet = apiGet as jest.Mock;

const FULL_SNAPSHOT = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], coils: [], system: {}, sessions: [],
};

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue(null);
  mockSnap = { ...FULL_SNAPSHOT };
});

// ── Ana Ekran: en kritik halka (E-stop bu ekranda) ───────────────────────────
it("KRİTİK: snapshot `activeTreatment` İÇERMESE BİLE Ana Ekran çökmez (E-stop erişimi korunur)", () => {
  mockSnap = { coils: [], notifications: [] }; // backend alanı atladı / boş gövde geldi
  expect(() => render(<DashboardScreen />)).not.toThrow();
});

it("Ana Ekran: snapshot TAMAMEN boş `{}` olsa da çökmez (parseJsonSafe zinciri)", () => {
  mockSnap = {};
  expect(() => render(<DashboardScreen />)).not.toThrow();
});

// TD-1 (INC-A-40, R4a-9): B2'den beri bildirimler / sistem bilgisi / ağ geçidi / bobin ızgarası "Ayrıntı" KATINDA — yalnız katlı görünümü çizen
// çökme kapıları o bileşenleri hiç çizmiyordu (ör. NotificationCenter `notifications ?? []` kalkarsa yeşil kalırdı). Katı da açıp ölç.
it("KRİTİK (TD-1): snapshot `{}` + 'Ayrıntı' AÇIK (bildirimler, sistem bilgisi, ağ geçidi, bobin ızgarası) çökmez", () => {
  mockSnap = {};
  let u!: ReturnType<typeof render>;
  expect(() => {
    u = render(<DashboardScreen />);
    fireEvent.press(u.getByTestId("ana-ayrinti"));
  }).not.toThrow();
  expect(u.queryByTestId("ana-ayrinti-icerik")).not.toBeNull();
});

it("KRİTİK (TD-1): çalışan bobin + eksik alanlı anlık durum (bildirim / tedavi yok) → kat kendiliğinden AÇIK, çökmez", () => {
  mockSnap = { coils: [{ id: 1, running: true, connected: true }] };
  let u!: ReturnType<typeof render>;
  expect(() => { u = render(<DashboardScreen />); }).not.toThrow();
  expect(u.queryByTestId("ana-ayrinti-icerik")).not.toBeNull();
  expect(u.getAllByText(/DONANIM ÇALIŞIYOR/).length).toBeGreaterThan(0);
});

it("Ana Ekran: donanım seans DIŞINDA çalışıyorsa uyarır (isActive false ama bobin running)", () => {
  mockSnap = { ...FULL_SNAPSHOT, coils: [{ id: 1, running: true, connected: true }] };
  const { getAllByText } = render(<DashboardScreen />);
  // durum kartı + cihaz özeti (G5b1b-5 — enerjiliyken özet "Cihaz hazır" DEMEZ)
  expect(getAllByText(/DONANIM ÇALIŞIYOR/)).toHaveLength(2);
});

it("KRİTİK: bobin verisi NORMALİZE EDİLMEMİŞ gelse de (undefined/string alanlar) Ana Ekran çökmez", () => {
  // Bu testi yazarken bulundu: bobin kartı `coil.magneticMt.toFixed(2)` çağırıyordu ve alanların
  // sayı olmasına LiveDataContext'in normalize etmesine GÜVENİYORDU. Normalize etmeyen tek bir
  // çağrı yeri Ana Ekran'ı (dolayısıyla ACİL DURDUR'u) çökertirdi. Tablo (CoilTable) kendi girdisini doğrular.
  mockSnap = {
    ...FULL_SNAPSHOT,
    coils: [
      { id: 1, running: true, connected: true },                              // alanlar YOK
      { id: 2, running: false, connected: true, magneticMt: "44.5", objectTemp: null }, // yanlış tip
    ],
  };
  const { getAllByText } = render(<DashboardScreen />);
  expect(getAllByText(/—|44,50/).length).toBeGreaterThan(0);
});

// ── Tedavi Geçmişi ───────────────────────────────────────────────────────────
it("KRİTİK: /history dizi DEĞİL nesne dönerse Geçmiş ekranı çökmez (beyaz ekran yok)", async () => {
  mockApiGet.mockResolvedValue({} as any); // boş 2xx gövdesinin eski davranışı
  const { getByText } = render(<TreatmentHistoryScreen />);
  await waitFor(() => expect(getByText(/Geçmiş kayıtlar yüklenemedi|kayıt bulunamadı|yüklenemedi/i)).toBeTruthy());
});

it("Geçmiş: /history null dönerse hata durumu gösterir, çökmez", async () => {
  mockApiGet.mockResolvedValue(null);
  expect(() => render(<TreatmentHistoryScreen />)).not.toThrow();
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
});

// ── KPI / Raporlar ───────────────────────────────────────────────────────────
it("KRİTİK: KPI yanıtı `last7Days`/`modeDistribution` İÇERMESE BİLE Raporlar çökmez", async () => {
  // Eski kod `setKpi(data)` ile state'i TÜMÜYLE değiştiriyordu → alanlar undefined kalıp .map patlıyordu.
  mockApiGet.mockResolvedValue({ totalSessions: 12 } as any);
  const { queryByText } = render(<KpiDashboardScreen />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
  expect(queryByText(/12/)).toBeTruthy();
});

it("KPI: bozuk tipli alanlar (dizi yerine string) güvenli varsayılana düşer", async () => {
  mockApiGet.mockResolvedValue({ totalSessions: 3, last7Days: "bozuk", modeDistribution: 7 } as any);
  expect(() => render(<KpiDashboardScreen />)).not.toThrow();
  await waitFor(() => expect(mockApiGet).toHaveBeenCalled());
});

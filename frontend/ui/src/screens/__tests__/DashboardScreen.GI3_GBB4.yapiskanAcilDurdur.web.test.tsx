// Author: mertaygn, cglrgrkn
/**
 * GI3 GB-B4 (DÜŞÜK · Y330'un Ana Ekran kopyası) — Ana Ekran'ın KENDİ ACİL DURDUR'u aşağı kaydırırken görünür alanda KALIR (yapışkan).
 * ==================================================================================================================================
 * ÖLÇÜLEN KUSUR (uç 3e4ae26d): bobin çalışırken Ana Ekran düğmesini "Aktif Seans" kartının İÇİNDE çiziyor ve `KendiDurdurmaIsareti`
 * takıyordu → kayan ACİL DURDUR gizli (A-51). Düğmenin yapışkan stili YOKTU (Kontrol ekranı Y330 ile aldı, Ana Ekran almadı) ve kartın
 * altında bobin ızgarası (7 kart) + kabin sensörü + bildirim / sistem panelleri var → aşağı kaydırınca ekranda ACİL DURDUR kalmıyordu.
 * ⚠️ CSS `position: sticky` öğeyi yalnız KENDİ ebeveyninin kutusu içinde tutar: düğme kartın içinde kalsaydı kart görünür alandan
 * çıkınca düğme de giderdi → düzeltme düğmeyi (yeni düğme EKLEMEDEN) ekran kabının doğrudan çocuğu yapar (Kontrol ekranındaki gibi);
 * stil Kontrol'le TEK kaynak (`theme/tokens` `YAPISKAN_ACIL_DURDUR`).
 * ⚠️ jsdom yerleşim / kaydırma hesaplamaz (Y330 kapısıyla aynı sınır): "kaydırılmış ekranda görünür" sözleşmesi yapışkan stil + kapsayıcı
 * blok (ebeveyn = ekranın tüm içeriğini taşıyan kap) ile ölçülür; gerçek kaydırma tezgâh listesinde.
 * SAHTE (en alt kat): bağlamlar (canlı veri, profil), `useSessionControl` (durdurma sayacı), ağ / servisler, kabuk süsleri.
 * GERÇEK: DashboardScreen, KendiDurdurmaIsareti, tema.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
const mockAcilDurdur = jest.fn();
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: mockAcilDurdur,
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live",
    haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(),
    refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";

const bobin = (id: number, running: boolean) => ({
  id, running, connected: true, frequencyHz: running ? 100 : 0, dutyCycle: running ? 40 : 0,
  magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, measuredFields: [],
});
const snap = (running: boolean) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline", patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, running && i === 1)),
  notifications: [], system: {},
});
const ETIKET = "Acil durdur"; // guvenlik.acilDurdur.erisimEtiketi (kritik metin)

/** DOM'da düğmenin ebeveyni olacak EN YAKIN yerel (host) ata — CSS sticky'nin kapsayıcı bloğu. */
type Dugum = ReturnType<ReturnType<typeof render>["getByLabelText"]>;
function hostEbeveyn(n: Dugum): Dugum | null {
  let p = n.parent;
  while (p && typeof p.type !== "string") p = p.parent;
  return p;
}

const yerelCocuklar = (n: Dugum): Dugum[] => n.children.flatMap((c: Dugum | string) => (typeof c === "string" ? [] : typeof c.type === "string" ? [c] : yerelCocuklar(c)));
/** Ekranın bütün bölümlerini taşıyan kap: kökten inerken birden çok yerel çocuğu olan İLK düğüm (`Page` içeriği tek bir iç kutuda tutar). */
function ekranKabi(u: ReturnType<typeof render>): Dugum {
  let kap = u.root;
  while (yerelCocuklar(kap).length === 1) [kap] = yerelCocuklar(kap);
  return kap;
}

beforeEach(() => mockAcilDurdur.mockClear());

it("KIRMIZI (GB-B4): bobin çalışırken Ana Ekran'ın KENDİ ACİL DURDUR'u yapışkan (sticky, üstte, katmanda önde; fixed DEĞİL)", () => {
  mockSnap = snap(true);
  const u = render(<DashboardScreen />);
  expect(u.queryAllByLabelText(/acil durdur/i)).toHaveLength(1); // YENİ düğme eklenmedi
  const stil = StyleSheet.flatten(u.getByLabelText(ETIKET).props.style) as Record<string, unknown>;
  expect(stil.position).toBe("sticky");
  expect(typeof stil.top).toBe("number");
  expect(Number(stil.top)).toBeGreaterThanOrEqual(0);
  expect(Number(stil.zIndex)).toBeGreaterThanOrEqual(10);
  expect(stil.backgroundColor).toBe("#CF2030"); // ekranın kendi düğme görünümü aynen
});

it("KIRMIZI (GB-B4): yapışkan düğmenin kapsayıcı bloğu EKRAN KABI (kart değil) — kart görünür alandan çıkınca düğme gitmez", () => {
  mockSnap = snap(true);
  const u = render(<DashboardScreen />);
  const ebeveyn = hostEbeveyn(u.getByLabelText(ETIKET));
  // ekran kabı: bobin ızgarası, kabin sensörü ve alt paneller de bunun çocukları (boole karşılaştırma: ağaç farkı yazdırılmaz)
  expect({ ebeveynEkranKabi: ebeveyn === ekranKabi(u) }).toEqual({ ebeveynEkranKabi: true });
  // aparat: kap gerçekten ekranın TÜM içeriğini taşır (düğmeden SONRA gelen bobin bölümü de onun altında)
  expect(ekranKabi(u).findByProps({ children: "Bobin Durumları" })).toBeTruthy();
});

it("seans AKTİFKEN de aynı: kart seans bilgisini (kalan süre) gösterir, düğme ekran kabında yapışkan", () => {
  mockSnap = {
    ...snap(true),
    activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 29, elapsedSec: 10, durationSec: 1800 },
  };
  const u = render(<DashboardScreen />);
  expect(u.getByText("Çalışan bobin: 1 | Kalan: 29 dk")).toBeTruthy(); // ana.calisanBobinKalan
  const dugme = u.getByLabelText(ETIKET);
  expect((StyleSheet.flatten(dugme.props.style) as Record<string, unknown>).position).toBe("sticky");
  expect({ ebeveynEkranKabi: hostEbeveyn(dugme) === ekranKabi(u) }).toEqual({ ebeveynEkranKabi: true });
});

it("basış AYNI acil durdurma yolunu çağırır (her dokunuş — çift dokunma koruması YOK)", async () => {
  mockSnap = snap(true);
  const u = render(<DashboardScreen />);
  await act(async () => {
    fireEvent.press(u.getByLabelText(ETIKET));
    fireEvent.press(u.getByLabelText(ETIKET));
  });
  expect(mockAcilDurdur).toHaveBeenCalledTimes(2);
});

it("karşıt: bobin çalışmıyorken Ana Ekran ACİL DURDUR çizmez (işaret de takılmaz → kayan düğme kuralı aynen)", () => {
  mockSnap = snap(false);
  const u = render(<DashboardScreen />);
  expect(u.queryAllByLabelText(/acil durdur/i)).toHaveLength(0);
  // G5b-1b (UX-008): boşta tek cihaz satırı "Cihaz hazır · N/N bobin bağlı" (eski "Sistem Hazır" özet kartı yerine)
  expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz hazır");
  expect(u.getByTestId("ana-cihaz-ozeti-alt").props.children).toMatch(/^\d+\/\d+ bobin bağlı$/);
});

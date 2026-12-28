// Author: mertaygn, cglrgrkn
/**
 * INC-G1-2 (erken inceleme G1-UX001-1, YÜKSEK · UX-001 · Y562 karar 5) — `/session/stop` 409 (`hardware_stop_unconfirmed`) yolunda da
 * "Seans Gözlem Notu" penceresi AÇILMAZ.
 * ================================================================================================================================
 * KUSUR (UX-001 kanıtı `V-dur-01-durdur-basti.jpg`): teyitsizlik bayrağı yalnız Kontrol'ün kendi `/coil/batch` sonucundan kuruluyordu.
 * STM kablosu çıkıkken `/session/stop` 409 döner → KANCA "Durdurma onaylanamadı — bobin 1..7" uyarısını açıp seansı kapatır ama `true`
 * döndüğü için ekran bunu DUYMAZ; ardından `/coil/batch` (STOP yalnız kuyruğa verilir) "success" der → pencere uyarının ÜSTÜNE açılır,
 * ekranın ACİL DURDUR'u pencerenin altında kalır. Kartın "Durdur"u (`onStop = stopSession`) batch turu hiç koşmadığı için doğrudan açıyordu.
 * Eski kapı (`ControlScreen.UX001.obsNoteUnconfirmed`) kancayı TÜMDEN sahte ettiği için 409 kolunu hiç koşmuyordu → burada GERÇEK kanca.
 *
 * Gerçek: `ControlScreen` + `useSessionControl`. Sahte: apiClient (409 → `onHttpError` + null), ACİL DURDUR servisi, pencere (her `visible`
 * kaydedilir — bir kare bile açılırsa yakalanır), seans kartı (yalnız Durdur düğmesi).
 * KARŞIT: teyitli durdurmada pencere AÇILIR (not kaybolmaz).
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
const mockEstop = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/session/active"
      ? { is_active: true, mode: "Manuel", frequency: 10, intensity: 1, duration_minutes: 10, elapsed_sec: 5, db_session_id: 41 }
      : null,
  ),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: (...a: unknown[]) => mockEstop(...a) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => {
  const { Text } = jest.requireActual("react-native");
  return { SessionProgressCard: (p: { onStop: () => void }) => <Text onPress={p.onStop}>kart-durdur</Text> };
});
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
const mockGorunur: boolean[] = [];
let mockModal: { visible?: boolean; session?: unknown } = {};
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { visible?: boolean; session?: unknown }) => {
    mockModal = p;
    mockGorunur.push(!!p.visible);
    return null;
  },
}));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

// UX-001 (+087, LISTE-243-TAMAM §1-5): not penceresi artık kendiliğinden AÇILMAZ — seans kartının yerinde isteğe bağlı TEK SATIR.
// "Sunuldu" = satır VAR ya da pencere açık (güvenlik iddiası ikisini de yasaklar); notuAc = satıra dokun → pencere açık mı.
let sonEkran: ReturnType<typeof render> | null = null;
const notSatiri = () => sonEkran?.queryByTestId("kontrol-gozlem-satiri-ac") ?? null;
const notSunuldu = () => notSatiri() !== null || mockModal.visible === true;
const notuAc = () => {
  const satir = notSatiri();
  if (satir) fireEvent.press(satir);
  return mockModal.visible === true;
};

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const OK = { status: "success", results: [1, 2, 3, 4, 5, 6, 7].map(() => ({ status: "success" })) };
type Secenek = { onHttpError?: (k: number, d?: string, g?: unknown) => void };

/** `/session/stop` yanıtı: 409 (gövdede teyitsiz liste) ya da 200; `/coil/batch` HEP "success" (STOP kuyruğa verildi). */
function sunucu(oturumStop: "409" | "409bos" | "ok") {
  mockApiPost.mockImplementation(async (yol: string, _g: unknown, _f: unknown, op?: Secenek) => {
    if (yol === "/session/stop") {
      if (oturumStop !== "ok") {
        op?.onHttpError?.(409, "STOP doğrulanamadı", oturumStop === "409" ? { hardware_stop_unconfirmed: [1, 2, 3, 4, 5, 6, 7] } : {});
        return null;
      }
      return { status: "success" };
    }
    return yol === "/coil/batch" ? OK : { status: "success" };
  });
}

async function seansliEkran() {
  const u = render(<ControlScreen />);
  sonEkran = u;
  await act(async () => {}); // /session/active → seans sürüyor
  await act(async () => {});
  return u;
}
const uyarilar = () => mockAlert.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockEstop.mockReset();
  mockGorunur.length = 0;
  mockModal = {};
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [], coils: [1, 2, 3, 4, 5, 6, 7].map(bobin), system: {}, sessions: [],
  };
});

describe("INC-G1-2 — /session/stop 409 yolunda gözlem notu teyitsiz uyarının üstüne AÇILMAZ (gerçek kanca)", () => {
  it("KRİTİK (Kontrol Durdur): 409 + batch 'success' → kancanın 'Durdurma onaylanamadı' uyarısı çıkar, pencere HİÇBİR karede görünmez", async () => {
    sunucu("409");
    const u = await seansliEkran();
    expect(u.queryByText("kart-durdur")).not.toBeNull(); // aparat: seans gerçekten sürüyor
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    await act(async () => {});
    expect(mockApiPost.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["/session/stop", "/coil/batch"]));
    expect(uyarilar()).toContain("Durdurma onaylanamadı");
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    expect(mockModal.session ?? null).toBeNull();
  });

  it("KRİTİK (seans kartının Durdur'u — batch turu YOK): 409 → pencere HİÇBİR karede görünmez", async () => {
    sunucu("409");
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("kart-durdur"));
    });
    await act(async () => {});
    expect(uyarilar()).toContain("Durdurma onaylanamadı");
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
  });

  it("KRİTİK (ACİL DURDUR teyitsiz, mandal GELMEDİ — sunucuya ulaşılamadı): pencere HİÇBİR karede görünmez", async () => {
    sunucu("ok");
    mockEstop.mockResolvedValue({ confirmed: false, kartReddetti: false });
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByTestId("kontrol-acil-durdur-tum"));
    });
    await act(async () => {});
    expect(mockEstop).toHaveBeenCalled();
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
  });

  it("KARŞIT (teyitli durdurma): /session/stop 200 + batch 'success' → pencere AÇILIR (not kaybolmaz); teyitsizlik sonraki seansa taşınmaz", async () => {
    sunucu("ok");
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("kart-durdur"));
    });
    await act(async () => {});
    expect(uyarilar()).not.toContain("Durdurma onaylanamadı");
    expect(notuAc()).toBe(true);
  });

});

// INC-G1-5 (erken inceleme G1-DG-6, DÜŞÜK · UX-001): ACİL DURDUR mandalı seans kapanmadan ÖNCE gelince (olağan sıra: WS mandal yayını HTTP
// yanıtından önce) düşen kenar notu kuruyor, pencere `visible` koşulunda mandal olmadığından EN AZ BİR karede açılıp etkiyle kapanıyordu
// (Android'de teyitsiz uyarının üstünde yanıp sönme). Pencere mandal kuruluyken HİÇBİR karede görünmez; mandal kalkınca bekleyen not gelmez.
describe("INC-G1-5 — mandal kuruluyken gözlem notu bir kare bile açılmaz", () => {
  it("KRİTİK: mandal seans kapanmadan ÖNCE kurulu, teyitli durdurma → pencere HİÇBİR karede görünmez", async () => {
    sunucu("ok");
    mockSnap = { ...mockSnap, estopMandali: { aktif: true, neden: "manual", zaman: 1 } };
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("kart-durdur"));
    });
    await act(async () => {});
    expect(uyarilar()).not.toContain("Durdurma onaylanamadı"); // aparat: teyitli kol (pencereyi yalnız mandal kapatır)
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    // Mandal sonradan kalkınca ("Sıfırla") bekleyen not GERİ GELMEZ.
    mockSnap = { ...mockSnap, estopMandali: { aktif: false, neden: null, zaman: 2 } };
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
  });

  it("KRİTİK: not açıkken mandal GELİNCE (başka istemcinin ACİL DURDUR'u) pencere AYNI karede kapanır", async () => {
    sunucu("ok");
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("kart-durdur"));
    });
    await act(async () => {});
    expect(notuAc()).toBe(true); // aparat: teyitli durdurma → not açık
    const once = mockGorunur.length;
    mockSnap = { ...mockSnap, estopMandali: { aktif: true, neden: "manual", zaman: 3 } };
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(mockGorunur.slice(once)).not.toContain(true);
  });
});

describe("INC-G1-2 — kanca `durdurmaTeyitsiz()`: SON durdurma isteğinin sonucu (her istekte yeniden kurulur)", () => {
  it("409 → true · sonraki teyitli /session/stop → false · teyitsiz ACİL DURDUR → true · teyitli ACİL DURDUR → false", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSessionControl } = require("@/hooks/useSessionControl");
    const { renderHook } = jest.requireActual("@testing-library/react-native");
    const { result, unmount } = renderHook(() => useSessionControl());
    await act(async () => {});
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    sunucu("409");
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(true);
    sunucu("ok");
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    mockEstop.mockResolvedValueOnce({ confirmed: false, kartReddetti: false });
    await act(async () => {
      await result.current.emergencyStop();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(true);
    mockEstop.mockResolvedValueOnce({ confirmed: true, kartReddetti: false });
    await act(async () => {
      await result.current.emergencyStop();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    unmount();
  });

  it("sunucuya ulaşılamayan /session/stop (null, 409 değil) teyitsiz SAYILMAZ (seans kapanmaz — düşen kenar yok); yeni seans bayrağı sıfırlar", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSessionControl } = require("@/hooks/useSessionControl");
    const { renderHook } = jest.requireActual("@testing-library/react-native");
    const { result, unmount } = renderHook(() => useSessionControl());
    await act(async () => {});
    sunucu("409");
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(true);
    mockApiPost.mockImplementation(async () => null); // sunucuya ulaşılamadı → yeni istek bayrağı sıfırlar (seans kapanmaz)
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    sunucu("409bos"); // 409 gövdesi listesiz de olsa teyitsiz
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(true);
    mockApiPost.mockImplementation(async (yol: string) => (yol === "/session/start" ? { status: "success" } : null));
    await act(async () => {
      await result.current.startSession({ mode: "Manuel", frequency: 10, duty: 20, intensity: 1, durationMinutes: 5 });
    });
    expect(result.current.isActive).toBe(true); // aparat: yeni seans başladı
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    let sonuc: boolean | undefined;
    await act(async () => {
      sonuc = await result.current.stopSession();
    });
    expect(sonuc).toBe(false);
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    unmount();
  });

  it("başka istemcide başlatılan seansın BENİMSENMESİ de bayrağı sıfırlar (önceki teyitsizlik yeni seansın notunu kapatmaz)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSessionControl } = require("@/hooks/useSessionControl");
    const { renderHook } = jest.requireActual("@testing-library/react-native");
    const { result, unmount } = renderHook(() => useSessionControl());
    await act(async () => {});
    sunucu("409");
    await act(async () => {
      await result.current.stopSession();
    });
    expect(result.current.durdurmaTeyitsiz()).toBe(true);
    await act(async () => {
      result.current.benimse({ isActive: true, mode: "AI", frequencyHz: 5, intensityMt: 1, remainingMin: 9, elapsedSec: 60, durationSec: 600 });
    });
    expect(result.current.isActive).toBe(true);
    expect(result.current.durdurmaTeyitsiz()).toBe(false);
    unmount();
  });
});

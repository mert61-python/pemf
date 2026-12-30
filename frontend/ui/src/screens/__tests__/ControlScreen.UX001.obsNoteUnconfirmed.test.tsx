// Author: mertaygn, cglrgrkn
/**
 * UX-001 · Y558 · Y562 karar 5 (istem 136 G1) — teyitsiz durdurmada ve ACİL DURDUR'dan sonra "Seans Gözlem Notu" penceresi AÇILMAZ.
 * ================================================================================================================================
 * ÖLÇÜLEN KUSUR (`ZINCIR\ux\goruntu\pc\V\V-dur-01-durdur-basti.jpg`, `V-estop-01-basildi.jpg`): Durdur / ACİL DURDUR doğrulanamayınca
 * çıkan "Durdurma onaylanamadı" uyarısının ÜSTÜNE gözlem notu penceresi açılıyor, uyarının yarısını örtüyordu. Kök: pencere
 * `obsSession !== null && !hardwareRunningOutOfSession` ile açılıyordu — durdurma turunun SONUCUNA (teyit) ve ACİL DURDUR
 * mandalına bakmıyordu; `stopSession` seansı kapatır kapatmaz (bobin STOP'larının yanıtı gelmeden) açılıyordu.
 * SAHİP (Y562 karar 5): pencere teyitsiz durdurmada ve ACİL DURDUR'dan sonra HİÇ açılmaz (tek satırlık not G5b grup 2'de).
 *
 * GEÇ GELEN VERİ (proje CLAUDE.md): teyit (durdurma turunun sonucu) ve mandal SONRA gelir / HİÇ gelmez / ÖNCE gelir — her sırada
 * pencere teyitsizlikte açılmaz, teyitli normal bitişte açılır (not kaybolmaz). Pencere bileşeni sahtedir: son `visible` okunur.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
let mockSc: { isActive: boolean; treatment: unknown };
const mockStop = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, starting: false, sessionStopping: false, stopping: false, error: null,
    lastError: () => null, startSession: jest.fn(async () => true), stopSession: (...a: unknown[]) => mockStop(...a),
    emergencyStop: jest.fn(), dbSessionId: 41, benimse: jest.fn(), ...mockSc,
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: any;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
let mockModal: { visible?: boolean; session?: unknown; onClose?: () => void } = {};
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { visible?: boolean; session?: unknown; onClose?: () => void }) => {
    mockModal = p;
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

const TEDAVI = { mode: "Manuel", frequencyHz: 10, intensityMt: 1, durationSec: 600 };
const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const snap = (mandal: boolean | null = null) => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [],
  // Backend teyitten BAĞIMSIZ `running:false` yayınlar (D1.E04) → bobinler "durmuş" görünür; pencereyi bu kapatmaz.
  coils: [1, 2, 3, 4, 5, 6, 7].map(bobin),
  system: {}, sessions: [],
  ...(mandal === null ? {} : { estopMandali: { aktif: mandal, neden: "manual", zaman: 1 } }),
});

/** Ertelenmiş yanıt: durdurma turunun sonucunu testin seçtiği anda verir (teyit SONRA / HİÇ gelmez). */
function ertelenmis<T>() {
  let coz!: (v: T) => void;
  const soz = new Promise<T>((r) => (coz = r));
  return { soz, coz };
}

const OK = { status: "success", results: [{ status: "success" }] };
const TEYITSIZ = { status: "success", results: [{ status: "stm_unavailable" }] };

async function seansliEkran() {
  mockSc = { isActive: true, treatment: TEDAVI };
  const u = render(<ControlScreen />);
  sonEkran = u;
  await act(async () => {});
  return u;
}
/** Seansı bitir (`isActive` düşer) ve ekranı yeniden çiz — WS / kanca güncellemesinin karşılığı. */
async function seansBitti(u: ReturnType<typeof render>) {
  mockSc = { isActive: false, treatment: null };
  await act(async () => {
    u.rerender(<ControlScreen />);
  });
}
async function cizdir(u: ReturnType<typeof render>) {
  await act(async () => {
    u.rerender(<ControlScreen />);
  });
}

beforeEach(() => {
  mockKip = "veterinarian";
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockStop.mockReset();
  mockModal = {};
  mockSnap = snap();
});

describe("UX-001 — gözlem notu teyitsiz durdurmanın / ACİL DURDUR'un üstüne açılmaz", () => {
  it("KRİTİK (teyit SONRA, teyitsiz): durdurma turu sürerken ve teyitsiz bitince pencere AÇILMAZ, uyarı çıkar", async () => {
    const tur = ertelenmis<unknown>();
    mockApiPost.mockImplementation((yol: string) => (yol === "/coil/batch" ? tur.soz : Promise.resolve({ status: "success" })));
    mockStop.mockImplementation(async () => {
      mockSc = { isActive: false, treatment: null };
      return true;
    });
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    await cizdir(u); // seans kapandı (isActive düştü), bobin STOP yanıtı HENÜZ yok
    expect(mockModal.session).toBeTruthy(); // aparat: düşen kenar görüldü, not bekliyor
    expect(notSunuldu()).toBe(false);
    await act(async () => {
      tur.coz(TEYITSIZ);
    });
    expect(mockAlert.mock.calls.map((c) => String(c[0]))).toContain("Durdurma onaylanamadı");
    expect(notSunuldu()).toBe(false);
    expect(mockModal.session).toBeNull();
  });

  it("KRİTİK (teyit HİÇ gelmez): STOP yanıtı beklenirken pencere AÇILMAZ", async () => {
    mockApiPost.mockImplementation((yol: string) =>
      yol === "/coil/batch" ? new Promise(() => {}) : Promise.resolve({ status: "success" }),
    );
    mockStop.mockImplementation(async () => {
      mockSc = { isActive: false, treatment: null };
      return true;
    });
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    await cizdir(u);
    expect(mockModal.session).toBeTruthy();
    expect(notSunuldu()).toBe(false);
  });

  it("KARŞIT (teyit SONRA, teyitli): tur bitip bobinler teyit edilince pencere AÇILIR (not kaybolmaz)", async () => {
    const tur = ertelenmis<unknown>();
    mockApiPost.mockImplementation((yol: string) => (yol === "/coil/batch" ? tur.soz : Promise.resolve({ status: "success" })));
    mockStop.mockImplementation(async () => {
      mockSc = { isActive: false, treatment: null };
      return true;
    });
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
    await act(async () => {
      tur.coz(OK);
    });
    expect(mockAlert).not.toHaveBeenCalled();
    expect(notuAc()).toBe(true);
    expect((mockModal.session as { dbSessionId?: number }).dbSessionId).toBe(41);
  });

  it("KRİTİK (teyit ÖNCE): teyitsiz tur seans kapanmadan biter, seans SONRA kapanır → pencere yine AÇILMAZ", async () => {
    mockApiPost.mockImplementation(async (yol: string) => (yol === "/coil/batch" ? TEYITSIZ : { status: "success" }));
    mockStop.mockImplementation(async () => false); // /session/stop ulaşamadı; seans WS'ten SONRA kapanır
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    expect(mockAlert.mock.calls.map((c) => String(c[0]))).toContain("Durdurma onaylanamadı");
    await seansBitti(u);
    expect(notSunuldu()).toBe(false);
    expect(mockModal.session).toBeNull();
  });

  it("KARŞIT (yeni seans): önceki seansın teyitsizliği SONRAKİ seansın teyitli bitişinde pencereyi kapatmaz", async () => {
    mockApiPost.mockImplementation(async (yol: string) => (yol === "/coil/batch" ? TEYITSIZ : { status: "success" }));
    mockStop.mockImplementation(async () => {
      mockSc = { isActive: false, treatment: null };
      return true;
    });
    const u = await seansliEkran();
    await act(async () => {
      fireEvent.press(u.getByText("Durdur"));
    });
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
    // İkinci seans: başka istemciden başladı, süresi doldu (Durdur'a basılmadı) → normal bitiş.
    mockSc = { isActive: true, treatment: TEDAVI };
    await cizdir(u);
    await seansBitti(u);
    expect(notuAc()).toBe(true);
  });

  it("KRİTİK (ACİL DURDUR ÖNCE): mandal seans kapanmadan geldi → pencere AÇILMAZ, Sıfırla'dan sonra da AÇILMAZ", async () => {
    const u = await seansliEkran();
    mockSnap = snap(true);
    await cizdir(u);
    await seansBitti(u);
    expect(notSunuldu()).toBe(false);
    mockSnap = snap(false); // operatör "Sıfırla"
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
    expect(mockModal.session).toBeNull();
  });

  it("KRİTİK (ACİL DURDUR SONRA): seans bitti, pencere açıldı, mandal GEÇ geldi → pencere kapanır, Sıfırla'dan sonra açılmaz", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    expect(notuAc()).toBe(true); // aparat: mandal gelmeden normal bitiş gibi açıldı
    mockSnap = snap(true);
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
    mockSnap = snap(false);
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
  });

  it("KARŞIT (normal bitiş): mandal yok, durdurma turu yok → pencere AÇILIR (eski davranış)", async () => {
    const u = await seansliEkran();
    mockSnap = snap(false);
    await seansBitti(u);
    expect(notuAc()).toBe(true);
  });
});

describe("UX-001 (+087) — gözlem notu pencere DEĞİL, isteğe bağlı tek satır", () => {
  it("KRİTİK: normal bitişte pencere KENDİLİĞİNDEN açılmaz; satır görünür, dokununca o seansın penceresi açılır", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    expect(mockModal.visible).toBe(false);
    expect(u.queryByTestId("kontrol-gozlem-satiri")).not.toBeNull();
    expect(u.queryByText("Gözlem notu ekle (isteğe bağlı)")).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-gozlem-satiri-ac"));
    expect(mockModal.visible).toBe(true);
    expect(u.queryByTestId("kontrol-gozlem-satiri")).toBeNull(); // pencere açıkken satır yok
  });

  it("KRİTİK: pencere kapanınca (kaydedildi ya da atlandı) not bir daha sorulmaz; satır geri gelmez", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    expect(notuAc()).toBe(true);
    await act(async () => mockModal.onClose?.());
    expect(notSunuldu()).toBe(false);
    expect(mockModal.session).toBeNull();
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
  });

  // INC-B-40 (3) (R4a16-VG-2): A'nın dokunulmamış satırı B seansı boyunca bekliyor, B'nin teyitsiz (409) bitişinde yeniden beliriyordu → B için
  // yazılan not A'nın tıbbi kaydına gidiyordu.
  it("KRİTİK SIRA: A bitti (satıra dokunulmadı) → B başladı → B teyitsiz durduruldu → A'nın satırı GERİ GELMEZ", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    expect(notSatiri()).not.toBeNull(); // A'nın satırı bekliyor
    mockSc = { isActive: true, treatment: TEDAVI, dbSessionId: 42, durdurmaTeyitsiz: () => true } as never;
    await cizdir(u);
    mockSc = { isActive: false, treatment: null, dbSessionId: 42, durdurmaTeyitsiz: () => true } as never;
    await cizdir(u);
    expect(notSunuldu()).toBe(false);
    expect(mockModal.session).toBeNull();
  });

  it("KARŞIT: A'nın penceresi AÇIKKEN B başlarsa yazılmakta olan not SİLİNMEZ (gozlemNotuKorunmasi)", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    expect(notuAc()).toBe(true);
    const a = mockModal.session;
    mockSc = { isActive: true, treatment: TEDAVI, dbSessionId: 42 } as never;
    await cizdir(u);
    expect(mockModal.session).toBe(a);
  });

  it("araştırma profilinde satır numune gözlemini söyler", async () => {
    mockKip = "researcher";
    const u = await seansliEkran();
    await seansBitti(u);
    expect(u.queryByText("Örnek gözlem notu ekle (isteğe bağlı)")).not.toBeNull();
  });

  it("KRİTİK SIRA (güvenlik koşulu satırda da): seans bitti ama bir bobin HÂLÂ enerjili → satır SUNULMAZ; bobin durunca sunulur", async () => {
    const u = await seansliEkran();
    mockSnap = { ...snap(), coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ ...bobin(id), running: id === 2 })) };
    await seansBitti(u);
    expect(u.queryByTestId("kontrol-gozlem-satiri")).toBeNull();
    expect(mockModal.visible).toBe(false);
    mockSnap = snap();
    await cizdir(u);
    expect(u.queryByTestId("kontrol-gozlem-satiri")).not.toBeNull();
  });

  it("KRİTİK: 'Atla' (✕) → satır kalkar, pencere açılmaz; SONRAKİ seans bitince yeniden sorar (eski 'açık' bilgisi taşınmaz)", async () => {
    const u = await seansliEkran();
    await seansBitti(u);
    fireEvent.press(u.getByTestId("kontrol-gozlem-satiri-atla"));
    expect(u.queryByTestId("kontrol-gozlem-satiri")).toBeNull();
    expect(mockModal.visible).toBe(false);
    mockSc = { isActive: true, treatment: { ...TEDAVI, dbSessionId: 42 } };
    await cizdir(u);
    await seansBitti(u);
    expect(u.queryByTestId("kontrol-gozlem-satiri")).not.toBeNull();
    expect(mockModal.visible).toBe(false);
  });
});

it("KRİTİK SIRA (2.4.5): not satırının ✕'inden sonra yeri aynı yükseklikte boş kalır; ACİL DURDUR yerinden oynamaz. Yeni seans başlayınca bırakılır", async () => {
  mockApiPost.mockResolvedValue(OK);
  mockStop.mockResolvedValue(true);
  const u = await seansliEkran();
  await act(async () => { fireEvent.press(u.getByText("Durdur")); });
  await seansBitti(u);
  fireEvent(u.getByTestId("kontrol-gozlem-satiri"), "layout", { nativeEvent: { layout: { height: 72 } } });
  expect(u.queryByTestId("held-space")).toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gozlem-satiri-atla")); });
  expect(notSunuldu()).toBe(false);
  expect(u.getByTestId("held-space").props.style).toEqual({ height: 72 });
  await cizdir(u);
  expect(u.queryByTestId("held-space")).not.toBeNull();
  mockSc = { isActive: true, treatment: TEDAVI };
  await cizdir(u);
  expect(u.queryByTestId("held-space")).toBeNull();
});

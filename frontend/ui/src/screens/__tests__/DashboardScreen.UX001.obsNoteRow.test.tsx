// Author: mertaygn, cglrgrkn
/**
 * INC-A-49 (Y691, A:G5b-2 kapanışı K-G5b2-10) — UX-001 (+087) Ana Ekran'da da: seans Ana Ekran kartından durdurulunca gözlem notu
 * PENCERESİ kendiliğinden açılmaz; kartın yerinde isteğe bağlı TEK SATIR "Gözlem notu ekle (isteğe bağlı)" + ✕ Atla çıkar
 * (Kontrol'deki satırla AYNI metin ve AYNI güvenlik koşulları: teyitsiz durdurmada, ACİL DURDUR mandalında, enerjili bobinde, canlı
 * seansta YOK — `useGozlemNotuGosterilebilir` + `useObsNoteEdge`). Satıra dokununca o seansın penceresi açılır.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ObservationNotesModal: (p: { visible: boolean; session: unknown; onClose: () => void; numune?: boolean }) =>
      p.visible ? (
        <Text testID="gozlem-penceresi" onPress={p.onClose}>
          {JSON.stringify({ session: p.session, numune: p.numune })}
        </Text>
      ) : null,
  };
});

type Kanca = {
  isActive: boolean;
  treatment: { mode: string; frequencyHz: number; intensityMt: number; durationSec: number } | null;
  durdurmaTeyitsiz?: () => boolean;
  dbSessionId: number | null;
};
let mockKanca: Kanca;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockKanca,
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));

import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";

const TEDAVI = { mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, durationSec: 1800 };
const bobinler = (calisiyor: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisiyor, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Pamuk", species: "Kedi" },
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(false), notifications: [], system: {}, ...o,
});
const pencere = (u: ReturnType<typeof render>) => {
  const el = u.queryByTestId("gozlem-penceresi");
  return el ? (JSON.parse(el.props.children as string) as { session: Record<string, unknown>; numune: boolean }) : null;
};
const satir = (u: ReturnType<typeof render>) => u.queryByTestId("ana-gozlem-satiri");
const kartDurdur = (u: ReturnType<typeof render>) => fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
const durdur = (o: { teyitsiz?: boolean; snapSonra?: Record<string, unknown>; dbSessionId?: number } = {}) => {
  mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: o.dbSessionId ?? 41, durdurmaTeyitsiz: () => o.teyitsiz === true };
  mockSnap = anlik({ coils: bobinler(true) });
  const u = render(<DashboardScreen />);
  kartDurdur(u);
  mockKanca = { ...mockKanca, isActive: false, treatment: null };
  mockSnap = anlik(o.snapSonra);
  u.rerender(<DashboardScreen />);
  return u;
};

beforeEach(() => {
  mockMod = "veterinarian";
});

describe("INC-A-49 — UX-001 (+087) Ana Ekran'da da: gözlem notu pencere DEĞİL, isteğe bağlı tek satır", () => {
  it("KRİTİK: kartın Durdur'u ile biten seansta pencere KENDİLİĞİNDEN açılmaz; satır görünür, dokununca O seansın penceresi açılır", () => {
    const u = durdur();
    expect(pencere(u)).toBeNull();
    expect(satir(u)).not.toBeNull();
    expect(u.queryByText("Gözlem notu ekle (isteğe bağlı)")).not.toBeNull();
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)?.session).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
    expect(satir(u)).toBeNull(); // pencere açıkken satır yok
    fireEvent.press(u.getByTestId("gozlem-penceresi")); // pencere kapandı → not bitti, satır geri GELMEZ
    expect(pencere(u)).toBeNull();
    expect(satir(u)).toBeNull();
  });

  it("satır Kontrol'deki satırla AYNI dokunma hedefi + erişilebilirlik (✕ etiketi 'Atla')", () => {
    const u = durdur();
    const atla = u.getByTestId("ana-gozlem-satiri-atla");
    expect(atla.props.accessibilityLabel).toBe(i18n.t("hasta.gozlem.satirAtla"));
    expect(u.getByTestId("ana-gozlem-satiri-ac").props.accessibilityRole).toBe("button");
    // INC-A-63 (TD-8): başlıktaki "dokunma hedefi" sözü ÖLÇÜLÜR — iki düğme de ≥ 44 px yüksek, ✕ ≥ 44 px geniş.
    const boy = (id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as { minHeight?: number; minWidth?: number };
    expect(Number(boy("ana-gozlem-satiri-ac").minHeight)).toBeGreaterThanOrEqual(44);
    expect(Number(boy("ana-gozlem-satiri-atla").minHeight)).toBeGreaterThanOrEqual(44);
    expect(Number(boy("ana-gozlem-satiri-atla").minWidth)).toBeGreaterThanOrEqual(44);
  });

  it("araştırma profilinde satır numune gözlemini söyler, pencere NUMUNE kipinde", () => {
    mockMod = "researcher";
    const u = durdur();
    expect(u.queryByText("Örnek gözlem notu ekle (isteğe bağlı)")).not.toBeNull();
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)?.numune).toBe(true);
  });

  it("KRİTİK SIRA (güvenlik koşulu satırda da): seans bitti ama bobin HÂLÂ enerjili → satır SUNULMAZ; bobinler durunca sunulur", () => {
    const u = durdur({ snapSonra: { coils: bobinler(true) } });
    expect(satir(u)).toBeNull();
    expect(pencere(u)).toBeNull();
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(satir(u)).not.toBeNull();
  });

  // INC-A-71 (6) (K-b68): canlı bayrak hiç düşmeden (uygulama arka planda / iki mutabakat arası) başka seansa geçilebilir → önceki hayvanın
  // adı yeni seansın notuna taşınmaz (Kontrol'deki kuralla aynı, INC-B-46 (2)). [seans no, hasta adı] sırası Durdur'dan önce görülenlerdir.
  it.each<[string, [number | null, string][], string]>([
    ["başka seans, adı henüz yok → önceki ad YOK", [[41, "Pamuk"], [42, ""]], ""],
    ["seans no'su addan ÖNCE değişti → eski ad sonradan da taşınmaz", [[41, "Pamuk"], [42, "Pamuk"], [42, ""]], ""],
    ["başka seansın adı sonradan geldi → o ad", [[41, "Pamuk"], [42, ""], [42, "Boncuk"], [42, ""]], "Boncuk"],
    // INC-A-74 (3): ad canlı görüntüden hemen, seans no'su 2 sn'lik mutabakattan gelir → olağan sıra ÖNCE ad.
    ["yeni seansın adı no'sundan ÖNCE geldi → o ad KORUNUR", [[41, "Pamuk"], [41, "Boncuk"], [42, "Boncuk"], [42, ""]], "Boncuk"],
    ["eski seansın adı boşaldı, sonra yeni ad, sonra yeni no → yeni ad KORUNUR", [[41, "Pamuk"], [41, ""], [41, "Boncuk"], [42, "Boncuk"], [42, ""]], "Boncuk"],
    ["iki geçişte de ad hiç yenilenmedi → en eski ad da taşınmaz", [[41, "Pamuk"], [42, "Pamuk"], [43, "Pamuk"], [43, ""]], ""],
    ["ikinci geçişte ÖNCEKİ seans kendi adını sonradan aldı → o ad taşınmaz", [[41, "Pamuk"], [42, "Pamuk"], [42, "Boncuk"], [43, "Boncuk"], [43, ""]], ""],
    ["AYNI seansta ad boşaldı → ad KORUNUR (INC-A-53)", [[41, "Pamuk"], [41, ""]], "Pamuk"],
    ["seans no'su sonradan öğrenildi → aynı seans, ad KORUNUR", [[null, "Pamuk"], [41, ""]], "Pamuk"],
    ["seans no'su bir an okunamadı → aynı seans, ad KORUNUR", [[41, "Pamuk"], [null, ""]], "Pamuk"],
  ])("KRİTİK SIRA %s", (_ad, adimlar, beklenen) => {
    let u: ReturnType<typeof render> | null = null;
    for (const [dbSessionId, name] of adimlar) {
      mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId, durdurmaTeyitsiz: () => false };
      mockSnap = anlik({ coils: bobinler(true), patient: { name, species: "Kedi" } });
      if (u) u.rerender(<DashboardScreen />);
      else u = render(<DashboardScreen />);
    }
    kartDurdur(u!);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik({ patient: { name: "", species: "" } });
    u!.rerender(<DashboardScreen />);
    fireEvent.press(u!.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u!)?.session).toMatchObject({ patientName: beklenen, dbSessionId: adimlar[adimlar.length - 1][0] });
  });

  it("KRİTİK SIRA: geçişten sonra seans bitip AYNI adlı hayvanla yenisi başlarsa onun adı korunur (kural seansla sıfırlanır)", () => {
    const goster = (isActive: boolean, dbSessionId: number, name: string) => {
      mockKanca = { isActive, treatment: isActive ? TEDAVI : null, dbSessionId, durdurmaTeyitsiz: () => false };
      mockSnap = anlik({ coils: bobinler(isActive), patient: { name, species: "Kedi" } });
      return <DashboardScreen />;
    };
    const u = render(goster(true, 41, "Pamuk"));
    u.rerender(goster(true, 42, ""));
    u.rerender(goster(false, 42, ""));
    u.rerender(goster(true, 43, "Pamuk"));
    u.rerender(goster(true, 43, ""));
    kartDurdur(u);
    u.rerender(goster(false, 43, ""));
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)?.session).toMatchObject({ patientName: "Pamuk", dbSessionId: 43 });
  });

  it("KRİTİK SIRA (INC-A-76 (6)): biten seanstan sonra kenarsız geçişte 'önceki ad' BİTEN seansınki değil, son seansınkidir", () => {
    const goster = (isActive: boolean, dbSessionId: number, name: string) => {
      mockKanca = { isActive, treatment: isActive ? TEDAVI : null, dbSessionId, durdurmaTeyitsiz: () => false };
      mockSnap = anlik({ coils: bobinler(isActive), patient: { name, species: "Kedi" } });
      return <DashboardScreen />;
    };
    const u = render(goster(true, 41, "Pamuk"));
    u.rerender(goster(false, 41, ""));
    u.rerender(goster(true, 42, "Mia"));
    u.rerender(goster(true, 43, "Mia")); // bayrak düşmeden yeni seans; ad henüz eskisinin
    u.rerender(goster(true, 43, ""));
    kartDurdur(u);
    u.rerender(goster(false, 43, ""));
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)?.session).toMatchObject({ patientName: "", dbSessionId: 43 });
  });

  it("KARŞIT: teyitsiz durdurma ve ACİL DURDUR mandalı → satır da pencere de YOK", () => {
    const t = durdur({ teyitsiz: true });
    expect(satir(t)).toBeNull();
    expect(pencere(t)).toBeNull();
    const m = durdur({ snapSonra: { estopMandali: { aktif: true } } });
    expect(satir(m)).toBeNull();
    expect(pencere(m)).toBeNull();
  });

  it("KRİTİK: 'Atla' (✕) → satır kalkar, pencere açılmaz; SONRAKİ seans bitince yeniden sorar (eski 'açık' bilgisi taşınmaz)", () => {
    const u = durdur();
    fireEvent(satir(u)!, "layout", { nativeEvent: { layout: { height: 58 } } });
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-atla"));
    expect(satir(u)).toBeNull();
    expect(u.getByTestId("held-space").props.style).toEqual({ height: 58 }); // 2.4.5: altındaki düğmeler parmağın altına kaymaz
    expect(pencere(u)).toBeNull();
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 42, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(satir(u)).not.toBeNull();
    expect(pencere(u)).toBeNull();
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)?.session).toMatchObject({ obsKey: 2, dbSessionId: 42 });
  });

  it("KRİTİK: satır seans kartının YERİNDE (seans sürerken satır yok; kart kalkınca ilk öğe satır)", () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 41, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true), activeTreatment: { ...TEDAVI, isActive: true, remainingMin: 20, elapsedSec: 60 } });
    const u = render(<DashboardScreen />);
    // INC-A-63 (TD-8): yer ÇİZİM SIRASIYLA ölçülür — kart da satır da cihaz satırının ÜSTÜNDE.
    const sira = (id: string) => JSON.stringify(u.toJSON()).indexOf(`"testID":"${id}"`);
    expect(sira("ana-seans-karti")).toBeGreaterThan(-1);
    expect(sira("ana-seans-karti")).toBeLessThan(sira("ana-cihaz-durumu"));
    expect(satir(u)).toBeNull();
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(u.queryByTestId("ana-seans-karti")).toBeNull();
    expect(sira("ana-gozlem-satiri")).toBeGreaterThan(-1);
    expect(sira("ana-gozlem-satiri")).toBeLessThan(sira("ana-cihaz-durumu"));
  });
});

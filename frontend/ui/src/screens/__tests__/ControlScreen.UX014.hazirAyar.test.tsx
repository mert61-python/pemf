// Author: mertaygn, cglrgrkn
/**
 * UX-014 (Y562 karar 9, istem 136 G5-K) — Otomatik'te "Enflamasyon Azaltma", "Sinir Rejenerasyonu" + "literatür tabanlı parametre",
 * "📖 Literatür protokolü uygulandı" — HANGİ kaynak? Kısmi eşleşmede (`literature_partial`) hiçbir satır çizilmiyordu.
 * KARAR 9: Otomatik KALIR; adı "Hazır ayar (literatür)" + her hedefte kaynak satırı (şablonlar SHP-24 ayrı sekme — G7).
 * SÖZLEŞME: (1) sekme / mod adı "Hazır ayar (literatür)" (TR + EN); (2) hedef seçilince kaynak satırı: tam eşleşme "bu hedefe özel",
 * kısmi eşleşme "yakın hedefin dozu (birebir değil)", karşılık yok → mevcut wellness uyarısı; (3) KANIT DÜZEYİ yalnız sunucu
 * `evidence` verirse yazılır — KAYNAK / DÜZEY UYDURULMAZ (sunucu bugün göndermiyor → [KOORDİNATÖR], api_server D şeridinde).
 * Aparat dozKaynagiRozeti.test.tsx ile aynı.
 */
let mockKaynak = "literature_exact";
let mockKanit: string | undefined;
const mockApiPost = jest.fn(async () => ({
  status: "success",
  parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: mockKaynak, ...(mockKanit ? { evidence: mockKanit } : {}) },
}));

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));

jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 600,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, running: false, connected: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1,
  })),
  system: {}, sessions: [],
};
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
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { ControlScreen } from "@/screens/ControlScreen";

import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { targetButton } from "./controlScreenKit";

const depo = { setItem: async () => undefined };
async function hedefSec(hedef: string, sekme = "Hazır ayar (literatür)") {
  const u = render(<ControlScreen />);
  await act(async () => {});
  fireEvent.press(screen.getByLabelText(sekme));
  await act(async () => {});
  fireEvent.press(targetButton(screen, hedef));
  await act(async () => {});
  return u;
}

beforeEach(() => {
  mockApiPost.mockClear();
  mockKaynak = "literature_exact";
  mockKanit = undefined;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

describe("UX-014 — Hazır ayar (literatür): ad + kaynak satırı + kanıt düzeyi (uydurulmaz)", () => {
  it("KRİTİK: sekme adı 'Hazır ayar (literatür)' — 'Otomatik' YOK", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    expect(screen.queryByLabelText("Hazır ayar (literatür)")).not.toBeNull();
    expect(screen.queryByText("Hazır ayar")).not.toBeNull(); // telefonda simgenin altında kısa ad; ekran okuyucu tam adı söyler
    expect(screen.queryByText("Otomatik")).toBeNull();
  });

  it("KRİTİK (SESSİZ ölçü 22-12, telefon 360: '…(literatür)' 71 / 116 px KESİKTİ): sekme adları satıra iner, ortalı, kesilmez", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    for (const ad of ["Hazır ayar", "Manuel"]) {
      const metin = screen.getByText(ad);
      expect(metin.props.numberOfLines).toBeUndefined(); // satır sınırı yok → ad hiçbir ende ve yazı boyunda kesilmez
      expect((StyleSheet.flatten(metin.props.style) as { textAlign?: string }).textAlign).toBe("center");
    }
  });

  it("KRİTİK: tam eşleşmede kaynak satırı 'bu hedefe özel doz'", async () => {
    await hedefSec("Enflamasyon Azaltma");
    expect(screen.queryByText("Kaynak: uygulamadaki literatür protokol tablosu — bu hedefe özel doz.")).not.toBeNull();
  });

  it("KRİTİK: KISMİ eşleşmede (önce hiç satır yoktu) 'yakın hedefin dozu — birebir değil'", async () => {
    mockKaynak = "literature_partial";
    await hedefSec("Doku İyileşmesi");
    expect(screen.queryByText("Kaynak: uygulamadaki literatür protokol tablosu — yakın hedefin dozu (bu hedefe birebir değil).")).not.toBeNull();
  });

  it("KRİTİK: sunucu kanıt düzeyi verirse yazılır ('yüksek')", async () => {
    mockKanit = "high";
    await hedefSec("Enflamasyon Azaltma");
    expect(screen.queryByText("Kanıt düzeyi: yüksek")).not.toBeNull();
  });

  it.each([
    ["medium", "orta"],
    ["low", "düşük"],
  ])("'%s' düzeyi de çevrilir ('%s')", async (kanit, metin) => {
    mockKanit = kanit;
    await hedefSec("Enflamasyon Azaltma");
    expect(screen.queryByText(`Kanıt düzeyi: ${metin}`)).not.toBeNull();
  });

  it("KRİTİK (uydurulmaz): sunucu kanıt düzeyi VERMEZSE ya da bilinmeyen değer gelirse satır YOK", async () => {
    await hedefSec("Enflamasyon Azaltma");
    expect(screen.queryByText(/Kanıt düzeyi/)).toBeNull();
    mockKanit = "çok yüksek";
    fireEvent.press(screen.getByText("Sinir Rejenerasyonu"));
    await act(async () => {});
    expect(screen.queryByText(/Kanıt düzeyi/)).toBeNull();
  });

  it("İngilizce: 'Preset (literature)' + kaynak + kanıt düzeyi", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    mockKanit = "high";
    await hedefSec("Inflammation Reduction", "Preset (literature)");
    expect(screen.queryByText("Source: the in-app literature protocol table — dose specific to this goal.")).not.toBeNull();
    expect(screen.queryByText("Evidence level: high")).not.toBeNull();
  });
});

// INC-A-6 (erken inceleme A-G5K-6 dogruluk + A-G5K-3 test, DÜŞÜK · UX-014): kaynak / kanıt satırı yalnız BAŞARILI yanıtta yazılıyordu →
// istek başarısız olunca (ya da parametresiz yanıt) YENİ hedefin altında ÖNCEKİ hedefin "… bu hedefe özel doz" satırı kalıyor; değerler elle
// değiştirilince de satır silinmiyordu; önce gönderilen geç gelirse sonraki hedefin satırını eziyordu. Satır yalnız GÖSTERİLEN değerlerin kaynağıdır.
describe("INC-A-6 — kaynak / kanıt satırı bayat kalmaz", () => {
  const TAM = "Kaynak: uygulamadaki literatür protokol tablosu — bu hedefe özel doz.";

  it("KRİTİK: ikinci hedefte istek BAŞARISIZ → önceki hedefin kaynak satırı ve kanıt düzeyi GÖRÜNMEZ", async () => {
    mockKanit = "high";
    await hedefSec("Enflamasyon Azaltma");
    expect(screen.queryByText(TAM)).not.toBeNull(); // aparat
    mockApiPost.mockImplementationOnce(async () => null as never);
    fireEvent.press(screen.getByText("Sinir Rejenerasyonu"));
    await act(async () => {});
    expect(screen.queryByText(TAM)).toBeNull();
    expect(screen.queryByText("Kanıt düzeyi: yüksek")).toBeNull();
  });

  it.each([["87", "90"], ["47", "40"], ["27", "30"], ["1,25", "2"]])(
    "KRİTİK: değer elle değişince (%s → %s) kaynak satırı silinir — gösterilen doz artık literatürün değil",
    async (eski, yeni) => {
      await hedefSec("Enflamasyon Azaltma");
      expect(screen.queryByText(TAM)).not.toBeNull();
      fireEvent.changeText(screen.getByDisplayValue(eski), yeni);
      expect(screen.queryByText(TAM)).toBeNull();
    },
  );

  it("KRİTİK (sıra dışı yanıt): önce seçilen hedefin GEÇ gelen yanıtı sonrakinin değerlerini / satırını EZMEZ", async () => {
    let ilkCoz!: (v: unknown) => void;
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (ilkCoz = r)) as never);
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(targetButton(screen, "Enflamasyon Azaltma")); // yanıtı bekliyor
    await act(async () => {});
    mockKaynak = "literature_partial";
    fireEvent.press(screen.getByText("Sinir Rejenerasyonu")); // hemen yanıtlanır (87 / partial)
    await act(async () => {});
    expect(screen.queryByText(/yakın hedefin dozu/)).not.toBeNull();
    await act(async () => {
      ilkCoz({ status: "success", parameters: { freq: 11, duty: 12, duration: 13, intensity: 1, source: "literature_exact" } });
    });
    expect(screen.queryByDisplayValue("11")).toBeNull();
    expect(screen.queryByText(TAM)).toBeNull();
    expect(screen.queryByText(/yakın hedefin dozu/)).not.toBeNull();
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
  });
});

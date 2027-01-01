// Author: mertaygn, cglrgrkn
/**
 * I18N-P1 · AI geçmişi (AiHistoryScreen) ve KPI paneli (KpiDashboardScreen) iki dilde. TR göç öncesiyle BAYT BAYT aynı; EN doğru ve sade.
 * ⚠️ Beklenen metinler BURADA sabittir. VERİ: silme / değerlendirme istek gövdeleri ve dosya adları EN iken de TR ile aynıdır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

let mockKayitlar: unknown[] = [];
let mockKpi: unknown = null;
const mockApiPost = jest.fn(async (..._a: unknown[]): Promise<unknown> => ({ status: "success" }));
const mockIndir = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => {
    if (yol.startsWith("/ai/log")) return { status: "success", data: mockKayitlar };
    if (yol.startsWith("/kpi/summary")) return mockKpi;
    return null;
  }),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a), backendBuMakinede: () => false }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
let mockSnap: any = { coils: [], system: {}, notifications: [], sessions: [] };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0 }),
}));

import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { platformConfirm } from "@/services/apiClient";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const KAYIT = (id: number, ek: Record<string, unknown> = {}) => ({
  id,
  created_at: "2026-10-01T10:00:00",
  mode: "veterinarian",
  module_id: "disease",
  module_label: "Hastalık Analizi",
  patient_name: "Tekir",
  operator_email: "a@x.com",
  input_type: "clinical",
  result_summary: "Kedi Astımı (%62)",
  result_detail: { top_1_class: "feline asthma", perCoil: [{ id: 1 }, { id: 2 }] },
  confidence: 0.62,
  ...ek,
});

// Araç satırı düğmelerin adını içerik en az 600 px iken yazar (dar düzen: TG2e.layout testleri).
beforeEach(() => setWindow(760, 1334, 2));
afterAll(() => setWindow(750, 1334, 2));
beforeEach(() => {
  mockKayitlar = [KAYIT(1)];
  mockKpi = null;
  mockApiPost.mockClear();
  mockIndir.mockClear();
  (platformConfirm as jest.Mock).mockClear();
  mockSnap = { coils: [], system: {}, notifications: [], sessions: [] };
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});
async function enYap() {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
}
function metin(u: ReturnType<typeof render>): string {
  const topla = (n: any): string => {
    if (n == null) return "";
    if (typeof n === "string") return n;
    if (Array.isArray(n)) return n.map(topla).join("|");
    return topla(n.children);
  };
  return topla(u.toJSON());
}
async function gecmis() {
  const u = render(<AiHistoryScreen />);
  await waitFor(() => expect(metin(u)).toContain("Hastalık Analizi"));
  return u;
}

describe("AiHistoryScreen", () => {
  it("TR: başlık çubuğu, kapsam düğmeleri, hasta / modül çipleri, kart ve açılan ayrıntı göç öncesiyle aynı", async () => {
    const u = await gecmis();
    let m = metin(u);
    for (const s of ["1 kayıt", "Seç", "Yenile", "Benim Analizlerim", "Tümü"]) expect(m).toContain(s);
    // UX-076: yıkıcı "Tüm Analiz Geçmişini Sil" yalnız Seç kipinde
    expect(u.queryByLabelText("Kendi yapay zekâ analiz geçmişimi sil")).toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
    expect(metin(u)).toContain("Tüm Analiz Geçmişini Sil");
    expect(u.getByLabelText("Kendi yapay zekâ analiz geçmişimi sil")).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-cubugu-vazgec")); });
    expect(u.getByLabelText("Geçmişi yenile")).toBeTruthy();
    expect(u.getByLabelText("Benim analizlerim")).toBeTruthy();
    expect(u.getByLabelText("Tüm klinik analizleri")).toBeTruthy();
    const kart = u.getByLabelText("Hastalık Analizi kaydı");
    expect(kart.props.accessibilityHint).toBe("Ayrıntıları açar");
    await act(async () => {
      fireEvent.press(kart);
    });
    await act(async () => {
      fireEvent.press(u.getByTestId("ai-olcumler-1")); // ölçülen değerler "Ayrıntı"nın içinde
    });
    await act(async () => {
      fireEvent.press(u.getByLabelText("Diğer işlemler: Hastalık Analizi")); // UX-104: sil "⋮"nin içinde
    });
    m = metin(u);
    for (const s of ["Girdi tipi|Klinik değerler", "Güven|%62", "Kedi Astımı", "Bobin ayarları", "2 öğe", "PDF olarak kaydet", "Bu kaydı sil"]) {
      expect(m).toContain(s);
    }
    expect(u.getByLabelText("Hastalık Analizi kaydı, açık").props.accessibilityHint).toBe("Ayrıntıları kapatır");
    expect(u.getByLabelText("Hastalık Analizi sonucunu PDF olarak kaydet")).toBeTruthy();
    expect(u.getByLabelText("Hastalık Analizi kaydını sil")).toBeTruthy();
  });

  it("EN: aynı ekran İngilizce", async () => {
    await enYap();
    const u = await gecmis();
    let m = metin(u);
    for (const s of ["1 record", "Select", "Refresh", "My Analyses", "All"]) expect(m).toContain(s);
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
    expect(metin(u)).toContain("Delete All Analyses");
    expect(u.getByLabelText("Delete my AI analysis history")).toBeTruthy();
    await act(async () => { fireEvent.press(u.getByTestId("ai-secim-cubugu-vazgec")); });
    expect(u.getByLabelText("Refresh history")).toBeTruthy();
    expect(u.getByLabelText("My analyses")).toBeTruthy();
    expect(u.getByLabelText("All clinic analyses")).toBeTruthy();
    const kart = u.getByLabelText("Hastalık Analizi record");
    expect(kart.props.accessibilityHint).toBe("Expands the details");
    await act(async () => {
      fireEvent.press(kart);
    });
    await act(async () => {
      fireEvent.press(u.getByTestId("ai-olcumler-1"));
    });
    await act(async () => {
      fireEvent.press(u.getByLabelText("More actions: Hastalık Analizi")); // UX-104: sil "⋮"nin içinde
    });
    m = metin(u);
    for (const s of ["Input type|Clinical values", "Confidence|62%", "Feline Asthma", "Coil settings", "2 items", "Save as PDF", "Delete this record"]) {
      expect(m).toContain(s);
    }
    expect(u.getByLabelText("Hastalık Analizi record, expanded").props.accessibilityHint).toBe("Collapses the details");
    expect(u.getByLabelText("Save the result of Hastalık Analizi as a PDF")).toBeTruthy();
    expect(u.getByLabelText("Delete the record of Hastalık Analizi")).toBeTruthy();
  });

  it("KRİTİK: tekil + toplu silme onayları iki dilde; onay verilmezse istek GİTMEZ; filtreli sayaç", async () => {
    const kos = async (kartEtiketi: string, silEtiketi: string, gecmisiSil: string) => {
      (platformConfirm as jest.Mock).mockClear();
      const u = await gecmis();
      await act(async () => {
        fireEvent.press(u.getByLabelText(kartEtiketi));
      });
      await act(async () => {
        fireEvent.press(u.getByLabelText(/^(Diğer işlemler|More actions): /)); // UX-104: sil "⋮"nin içinde
      });
      await act(async () => {
        fireEvent.press(u.getByLabelText(silEtiketi));
      });
      const tekil = (platformConfirm as jest.Mock).mock.calls.pop();
      await act(async () => {
        fireEvent.press(u.getByTestId("ai-secim-kipi")); // UX-076: toplu silme Seç kipinde
      });
      await act(async () => {
        fireEvent.press(u.getByLabelText(gecmisiSil));
      });
      const toplu = (platformConfirm as jest.Mock).mock.calls.pop();
      u.unmount();
      return { tekil, toplu };
    };
    const tr = await kos("Hastalık Analizi kaydı", "Hastalık Analizi kaydını sil", "Kendi yapay zekâ analiz geçmişimi sil");
    expect(tr.tekil).toEqual(["Kaydı sil", "Hastalık Analizi · Tekir · 01.10.2026 10:00 analiz kaydı KALICI olarak silinecek. Bu işlem geri alınamaz.", "Sil", { tehlikeli: true }]);
    expect(tr.toplu).toEqual([
      "Tüm Analiz Geçmişini Sil",
      "Kendi ve sahipsiz (eski) yapay zekâ analiz kayıtlarınızın TAMAMI kalıcı olarak silinecek. Bu işlem geri alınamaz.\n\nHasta kayıtları ve seans geçmişi ETKİLENMEZ.",
      "Sil",
      { tehlikeli: true },
    ]);
    expect(mockApiPost).not.toHaveBeenCalled();
    await enYap();
    const en = await kos("Hastalık Analizi record", "Delete the record of Hastalık Analizi", "Delete my AI analysis history");
    expect(en.tekil).toEqual(["Delete record", expect.stringMatching(/^This AI analysis record will be PERMANENTLY deleted: Hastalık Analizi · Tekir · .+2026.+\. This cannot be undone\.$/), "Delete", { tehlikeli: true }]);
    expect(en.toplu).toEqual([
      "Delete All Analyses",
      "ALL of your own and ownerless (old) AI analysis records will be permanently deleted. This cannot be undone.\n\nPatient records and session history are NOT affected.",
      "Delete",
      { tehlikeli: true },
    ]);
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it("boş / hata / filtre iletileri iki dilde; çoğul sayaç (1 / 3 kayıt)", async () => {
    mockKayitlar = [];
    let u = render(<AiHistoryScreen />);
    await waitFor(() => expect(metin(u)).toContain("Henüz sonuç yok|Yapay zekâ ekranından bir değerlendirme yapın; sonuç burada saklanır." /* UX-078 */));
    u.unmount();
    await enYap();
    u = render(<AiHistoryScreen />);
    await waitFor(() =>
      expect(metin(u)).toContain("No results yet|Run an assessment from the AI screen; the result is kept here."),
    );
    u.unmount();
    mockKayitlar = [KAYIT(1), KAYIT(2), KAYIT(3)];
    u = render(<AiHistoryScreen />);
    await waitFor(() => expect(metin(u)).toContain("3 records"));
  });

  it("VERİ: silme / değerlendirme istek yolları ve dosya adı EN iken de aynı (paylaş)", async () => {
    const kos = async (kartEtiketi: string, paylas: string) => {
      mockIndir.mockClear();
      const u = await gecmis();
      await act(async () => {
        fireEvent.press(u.getByLabelText(kartEtiketi));
      });
      await act(async () => {
        fireEvent.press(u.getByLabelText(paylas));
      });
      const c = mockIndir.mock.calls.map((x) => [x[0], x[1]]);
      u.unmount();
      return c;
    };
    const tr = await kos("Hastalık Analizi kaydı", "Hastalık Analizi sonucunu PDF olarak kaydet");
    expect(tr).toEqual([["http://127.0.0.1:8000/api/ai/log/1/pdf", "PEMF_AI_Tekir_1.pdf"]]);
    await enYap();
    expect(await kos("Hastalık Analizi record", "Save the result of Hastalık Analizi as a PDF")).toEqual(tr);
  });
});

describe("KpiDashboardScreen", () => {
  afterEach(() => setWindow(750, 1334, 2));
  const KPI = { totalSessions: 3, completedSessions: 2, stoppedSessions: 1, avgDurationMin: 12.4, modeDistribution: { Manuel: 2 }, last7Days: [{ date: "2026-10-01", count: 3 }] };
  const bobin = (id: number, ek: object = {}) => ({
    id, connected: true, running: true, frequencyHz: 100, dutyCycle: 40, magneticMt: 1.5, objectTemp: 40, ambientTemp: 20, currentA: 0,
    stm32Driven: true, measuredFields: ["magneticMt", "objectTemp"], akimGuvenilmez: false, ...ek,
  });
  const ac = async () => {
    mockKpi = KPI;
    mockSnap = { coils: [bobin(1), bobin(2)], system: {}, notifications: [], sessions: [], patient: { name: "" } };
    setWindow(1280); // bobin tablosu geniş düzende açık durur
    const u = render(<KpiDashboardScreen />);
    await waitFor(() => expect(metin(u)).toMatch(/12\| \|(dk|min)/));
    return u;
  };

  it("TR: panel adları, sayı etiketleri, birimler", async () => {
    const m = metin(await ac());
    for (const s of [
      "Son 7 gün — seans sayısı",
      "Toplam 3",
      "Seans modu dağılımı",
      "Manuel · 2 seans", // INC-D-37 e3: tek modda pasta yerine tek satır
      "Toplam seans",
      "Tamamlanma",
      "Ort. süre",
      "Durdurulan / iptal", // INC-D-37 a2
      "Bağlı bobin",
      "Ort. Sıcaklık (2 bobin)|40,0 °C",
      "Ort. Manyetik (2 bobin)|1,50 mT",
      "Bobinler",
      "çalışıyor · 100 Hz",
    ]) {
      expect(m).toContain(s);
    }
  });

  it("EN: aynı panel İngilizce; çoğul 'coil(s)'; birim başlıkları aynı", async () => {
    await enYap();
    const m = metin(await ac());
    for (const s of [
      "Last 7 days — sessions",
      "Total 3",
      "Session mode split",
      "Manual · 2 sessions",
      "Total sessions",
      "Completion",
      "Avg. duration",
      "Stopped / canceled",
      "Connected coils",
      "Avg. Temperature (2 coils)",
      "Avg. Magnetic (2 coils)",
      "Coils",
      "running · 100 Hz",
    ]) {
      expect(m).toContain(s);
    }
  });

  it("KRİTİK: ölçüm yokken SAHTE sayı yok — tek satır 'ölçümü yok' / 'No temperature …'", async () => {
    mockKpi = KPI;
    mockSnap = { coils: [bobin(1, { objectTemp: 0, magneticMt: 0, measuredFields: [] })], system: {}, notifications: [], sessions: [] };
    setWindow(1280);
    let u = render(<KpiDashboardScreen />);
    await waitFor(() => expect(metin(u)).toContain("Sıcaklık ve alan ölçümü yok"));
    expect(metin(u)).not.toMatch(/0[.,]0 °C/);
    u.unmount();
    await enYap();
    u = render(<KpiDashboardScreen />);
    await waitFor(() => expect(metin(u)).toContain("No temperature or field reading"));
    expect(metin(u)).not.toMatch(/0[.,]0 °C/);
  });
});

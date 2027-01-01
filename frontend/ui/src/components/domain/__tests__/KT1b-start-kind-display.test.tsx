/**
 * KT1b (istem 89 · Y402) — ekran = kayıt. Seans kartı hangi Başlat'la başladığını yazar; geçmiş detayı başlatma türünü ve
 * "Bobin başına ayar" aralıklarını (PDF ile aynı kaynak: `/history/{id}/details`) gösterir; eski kayıt (alan yok) bozulmaz.
 * Bobin kartı SÜRE alanını da üst ekrana bildirir ("Bobin Ayarlarıyla Başlat" o süreyle sürer).
 * GERÇEK: bileşenler + katalog; SAHTE: apiClient (ağ sınırı).
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: async () => true,
  platformAlert: () => {},
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { aralikMetni, bobinAyarOzeti } from "@/utils/coilSettingSpan";
import { anyCoil } from "./coilLabel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

describe("seans kartı başlatma türü", () => {
  const kart = (tur?: "toplu" | "bobin" | null) => (
    <SessionProgressCard
      isActive mode="Manuel" elapsedSec={10} remainingSec={170} durationSec={180} frequencyHz={100} intensityMt={0}
      baslatmaTuru={tur} onStop={() => {}} onEmergencyStop={() => {}}
    />
  );
  it("toplu → 'Başlatma: Toplu Başlat' · bobin → 'Başlatma: Bobin Ayarlarıyla Başlat' · bilinmiyorsa satır YOK", () => {
    const u = render(kart("toplu"));
    expect(u.getByTestId("seans-baslatma-turu").props.children).toBe(T("seans.kart.baslatmaToplu"));
    u.rerender(kart("bobin"));
    expect(u.getByTestId("seans-baslatma-turu").props.children).toBe(T("seans.kart.baslatmaBobin"));
    u.rerender(kart(null));
    expect(u.queryByTestId("seans-baslatma-turu")).toBeNull();
    u.rerender(kart());
    expect(u.queryByTestId("seans-baslatma-turu")).toBeNull();
  });
});

describe("BG20 — seans kartında hedef", () => {
  const kart = (hedef?: string | null) => (
    <SessionProgressCard
      isActive mode="Otomatik" elapsedSec={10} remainingSec={170} durationSec={180} frequencyHz={15} intensityMt={0}
      hedef={hedef} onStop={() => {}} onEmergencyStop={() => {}}
    />
  );
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });
  it("hazır ayar hedefi adıyla yazar (TR + EN); hedefsiz seansta satır YOK", async () => {
    const u = render(kart("Doku İyileşmesi"));
    expect(u.getByTestId("seans-hedef").props.children).toBe(`Hedef: ${T("kontrol.hedef.dokuIyilesmesi")}`);
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(u.getByTestId("seans-hedef").props.children).toBe(`Target: ${T("kontrol.hedef.dokuIyilesmesi")}`);
    for (const h of [null, undefined, ""]) {
      u.rerender(kart(h));
      expect(u.queryByTestId("seans-hedef")).toBeNull();
    }
  });
});

describe("aralık biçimi (PDF ile aynı kural)", () => {
  it("eşitse tek sayı, değilse en küçük–en büyük; tam değilse 1 ondalık", () => {
    expect(aralikMetni([50, 50])).toBe("50");
    expect(aralikMetni([63, 147])).toBe("63–147");
    expect(aralikMetni([0.5, 2.4])).toBe("0,5–2,4");
    const t = i18n.t.bind(i18n) as unknown as Parameters<typeof bobinAyarOzeti>[0];
    expect(
      bobinAyarOzeti(t, { frequency: [63, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 5] }),
    ).toBe(T("seans.detay.bobinAyarAraligi", { frekans: "63–147", duty: "20–50", faz: "0–300", sure: "1–5" }));
  });
});

describe("geçmiş detayı", () => {
  const yanit = (ek: Record<string, unknown>) => ({
    session: { id: 41, session_date: "2026-12-04", treatment_mode: "Manuel", session_status: "completed", duration_minutes: 3, ...ek },
    coil_runs: [],
    sensor_samples: [],
  });
  function metin(d: any): string {
    if (d == null || typeof d === "boolean") return "";
    if (typeof d === "string" || typeof d === "number") return String(d);
    if (Array.isArray(d)) return d.map(metin).join("");
    return (d.children || []).map(metin).join("");
  }
  async function ciz(ek: Record<string, unknown>): Promise<string> {
    mockApiGet.mockReset();
    mockApiGet.mockResolvedValue(yanit(ek));
    const u = render(<SessionDetailModal visible sessionId={41} onClose={() => {}} />);
    await waitFor(() => expect(metin(u.toJSON())).toContain(T("seans.detay.durum")));
    const m = metin(u.toJSON());
    u.unmount();
    return m;
  }

  it("KRITIK: bobin ayarlarıyla başlayan seans — başlatma türü + 'Bobin başına ayar' aralıkları", async () => {
    const m = await ciz({
      baslatma_turu: "bobin",
      bobin_ayar_araligi: { frequency: [63, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 5] },
    });
    expect(m).toContain(T("seans.detay.baslatma"));
    expect(m).toContain(T("seans.detay.baslatmaBobin"));
    expect(m).toContain(T("seans.detay.bobinAyari"));
    expect(m).toContain(T("seans.detay.bobinAyarAraligi", { frekans: "63–147", duty: "20–50", faz: "0–300", sure: "1–5" }));
  });

  it("toplu başlayan seans türünü yazar", async () => {
    const m = await ciz({ baslatma_turu: "toplu", bobin_ayar_araligi: { frequency: [100, 100], duty: [25, 25], phase: [0, 0], duration_minutes: [3, 3] } });
    expect(m).toContain(T("seans.detay.baslatmaToplu"));
    expect(m).toContain(T("seans.detay.bobinAyarAraligi", { frekans: "100", duty: "25", faz: "0", sure: "3" }));
  });

  it("KARŞIT: eski kayıt (alanlar yok / null / tanınmayan tür) — satırlar çizilmez, ekran bozulmaz", async () => {
    for (const ek of [{}, { baslatma_turu: null, bobin_ayar_araligi: null }, { baslatma_turu: "uydurma" }]) {
      const m = await ciz(ek);
      expect(m).not.toContain(T("seans.detay.baslatma"));
      expect(m).not.toContain(T("seans.detay.bobinAyari"));
    }
  });
});

describe("bobin kartı süre bildirimi", () => {
  it("SÜRE alanı (elle ve toplu senkronla) üst ekrana bildirilir", async () => {
    const bildir = jest.fn();
    const p = {
      coilId: 2, connected: true, objectTemp: 0, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, currentA: 0,
      stm32Driven: true, stmConnected: true, measuredFields: [] as string[],
      defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20,
    };
    const u = render(<CoilParameterPanel {...p} running={false} onDegerler={bildir} />);
    expect(bildir).toHaveBeenLastCalledWith(2, expect.objectContaining({ duration: "20" }));
    await act(async () => { fireEvent.changeText(u.getByLabelText(anyCoil(T("kontrol.panel.sureDk"))), "2"); });
    expect(bildir).toHaveBeenLastCalledWith(2, expect.objectContaining({ duration: "2" }));
    u.rerender(<CoilParameterPanel {...p} running={false} onDegerler={bildir} defaultDuration={7} />);
    expect(bildir).toHaveBeenLastCalledWith(2, expect.objectContaining({ duration: "7" }));
  });
});

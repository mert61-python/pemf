/**
 * KT1 (istem 89 · Y395) — ekran = kart. Sahip: "her bir bobine ayrı faz ve duty ayarlasam bile 0 faz ve 50 duty ile çalışıyor,
 * UI da öyle göründü". Bobin başına sürüşte ekrandaki değerler kartın GERÇEKTEN aldığı değerlerdir:
 *  - seans kartı frekans çipi: kartın sürdüğü bobin frekansları (farklıysa aralık), tek "100 Hz" değil;
 *  - bobin paneli: kartın bildirdiği faz (ACK `P=`) okunur; giriş metni üst ekrana bildirilir (toplu Başlat onu sürer);
 *  - sürüş kipi: seans sürerken kilit SESSİZ değil — "durdurup yeniden başlatın" der.
 * SAHTE: apiClient (ağ sınırı).
 */
const mockApiPost = jest.fn(async () => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformConfirm: async () => true,
  platformAlert: () => {},
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { frekansDegeri } from "@/utils/frequencyText";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { DriveModePicker } from "@/components/domain/DriveModePicker";
import type { CoilStatus } from "@/types/domain";
import { anyCoil } from "./coilLabel";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);

describe("seans kartı frekans çipi", () => {
  it("kart bildirmediyse seans değeri; hepsi aynıysa tek değer; farklıysa en küçük–en büyük", () => {
    expect(frekansDegeri(100, null)).toBe("100");
    expect(frekansDegeri(100, [])).toBe("100");
    expect(frekansDegeri(100, [0, Number.NaN])).toBe("100"); // sürülmeyen / bozuk değer sayılmaz
    expect(frekansDegeri(100, [76, 76])).toBe("76"); // seans 100 dese de kart 76 sürüyor → 76
    expect(frekansDegeri(100, [107, 76, 147, 0])).toBe("76–147");
  });

  it("kartta aralık çizilir", () => {
    const u = render(
      <SessionProgressCard
        isActive mode="Manuel" elapsedSec={10} remainingSec={290} durationSec={300} frequencyHz={100} intensityMt={0}
        bobinFrekanslari={[76, 100, 147]} onStop={() => {}} onEmergencyStop={() => {}}
      />,
    );
    expect(u.getByText("76–147 Hz")).toBeTruthy();
    expect(u.queryByText("100 Hz")).toBeNull();
  });
});

const panel = {
  coilId: 3, connected: true, objectTemp: 0, frequencyHz: 107, dutyCycle: 30, magneticMt: 0, currentA: 0,
  stm32Driven: true, stmConnected: true, measuredFields: [] as string[],
  defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20,
};

describe("bobin paneli", () => {
  it("sürülürken kartın bildirdiği fazı okur (0° gerçek değer); sürülmüyorsa / bildirilmediyse '-'", () => {
    const u = render(<CoilParameterPanel {...panel} running fazDerece={90} />);
    expect(u.getByText("90")).toBeTruthy();
    expect(u.getByText("°")).toBeTruthy();
    u.rerender(<CoilParameterPanel {...panel} running fazDerece={0} />);
    expect(u.getByText("0")).toBeTruthy();
    u.rerender(<CoilParameterPanel {...panel} running={false} fazDerece={90} />);
    expect(u.queryByText("90")).toBeNull();
    u.rerender(<CoilParameterPanel {...panel} running fazDerece={null} />);
    expect(u.queryByText("90")).toBeNull();
  });

  it("giriş metni (elle ve toplu senkronla) üst ekrana bildirilir", async () => {
    const bildir = jest.fn();
    const u = render(<CoilParameterPanel {...panel} running={false} onDegerler={bildir} />);
    expect(bildir).toHaveBeenLastCalledWith(3, { freq: "100", duty: "25", phase: "0", duration: "20" });
    await act(async () => { fireEvent.changeText(u.getByLabelText(anyCoil(T("kontrol.panel.fazDerece"))), "135"); });
    expect(bildir).toHaveBeenLastCalledWith(3, { freq: "100", duty: "25", phase: "135", duration: "20" });
    u.rerender(<CoilParameterPanel {...panel} running={false} onDegerler={bildir} defaultDuty={50} />);
    expect(bildir).toHaveBeenLastCalledWith(3, { freq: "100", duty: "50", phase: "135", duration: "20" });
  });
});

describe("sürüş kipi seans kilidi", () => {
  const bobinler = [1, 2, 3, 4, 5, 6, 7].map(
    (id) => ({ id, bipolarYetenek: id <= 5, unipolar: id > 5 }) as unknown as CoilStatus,
  );
  it("seans sürerken (kilitli) 'durdurup yeniden başlatın' der; boşta demez", () => {
    const u = render(<DriveModePicker coils={bobinler} stmConnected disabled />);
    expect(u.getByText(T("kontrol.surus.seansKilitli"))).toBeTruthy();
    u.rerender(<DriveModePicker coils={bobinler} stmConnected disabled={false} />);
    expect(u.queryByText(T("kontrol.surus.seansKilitli"))).toBeNull();
  });
});

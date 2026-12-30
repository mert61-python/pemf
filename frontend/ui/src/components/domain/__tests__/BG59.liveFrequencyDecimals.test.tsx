// Author: mertaygn, cglrgrkn
/** BG59: 7,83 Hz sürülürken ekranda "7 Hz" / "8 Hz" yazıyordu. Frekansın yazıldığı her yerde aynı sayı, dilin ondalık işaretiyle. */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => null), platformConfirm: async () => true, platformAlert: () => {} }));

import i18n from "i18next";
import { act, render, within } from "@testing-library/react-native";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { CoilReadings } from "@/components/domain/CoilReadings";
import { CoilTable } from "@/components/domain/CoilTable";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { frekansDegeri } from "@/utils/frequencyText";
import type { CoilStatus } from "@/types/domain";

const coil = (id: number, frequencyHz: number): CoilStatus => ({
  id, connected: true, running: true, frequencyHz, dutyCycle: 40, dutyEtkin: 40, phase: 120, magneticMt: 0, objectTemp: 0, ambientTemp: 0,
  currentA: 0, stm32Driven: true, measuredFields: [],
});
const card = (coils: number[]) => render(
  <SessionProgressCard isActive mode="Manuel" elapsedSec={10} remainingSec={290} durationSec={300} frequencyHz={7.83} intensityMt={0}
    bobinFrekanslari={coils} onStop={() => {}} onEmergencyStop={() => {}} />,
);

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it("seans kartı", async () => {
  expect(card([]).getByText("7,83 Hz")).toBeTruthy();
  expect(card([7.83, 7.83]).getByText("7,83 Hz")).toBeTruthy();
  expect(card([7.83, 100, 12.5]).getByText("7,83–100 Hz")).toBeTruthy();
  expect(card([7.83, 12.5]).getByText("7,83–12,5 Hz")).toBeTruthy();
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(frekansDegeri(100, [7.83, 12.5])).toBe("7.83–12.5");
});

it("bobin tablosu, rapor satırı ve bobin paneli", () => {
  const table = render(<CoilTable coils={[coil(1, 7.83), coil(2, 100), coil(3, undefined as never)]} />);
  const line = (id: number) => within(table.getByTestId(`coil-row-${id}`)).getAllByText(/./).map((x) => x.props.children).join("|");
  expect(line(1)).toContain("7,83 Hz");
  expect(line(2)).toContain("100 Hz");
  expect(line(3)).not.toContain("Hz"); // sayı olmayan değer ekranı çökertmez
  const report = render(<CoilReadings coils={[coil(1, 7.83)]} history={{}} narrow={false} showCurrent={false} stale={false} />);
  expect(report.getByText("çalışıyor · 7,83 Hz")).toBeTruthy();
  const panel = render(<CoilParameterPanel {...({ ...coil(3, 7.83), coilId: 3, stmConnected: true, defaultFreq: 100, defaultDuty: 25, defaultPhase: 0, defaultDuration: 20 } as never as React.ComponentProps<typeof CoilParameterPanel>)} />);
  expect(panel.getByText("7,83")).toBeTruthy();
});

// Author: mertaygn, cglrgrkn
/**
 * YE-12 — yedi bobin satırında aynı alanlar ve düğmeler var: ekran okuyucu «Frekans (Hz)», «Bobini durdur» diyor, hangi bobinin olduğunu
 * söylemiyordu. Ad artık bobini de taşır; ekranda görünen yazı değişmez.
 */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => ({ status: "success" })) }));

import { render } from "@testing-library/react-native";
import i18n from "i18next";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";

const panel = (over: object = {}) => (
  <CoilParameterPanel
    coilId={4} connected running={false} objectTemp={0} frequencyHz={0} dutyCycle={0} magneticMt={0} currentA={0} stm32Driven stmConnected showAdvanced
    {...over}
  />
);
const names = (u: ReturnType<typeof render>) =>
  u.UNSAFE_root.findAll((n: { type: unknown; props: { accessibilityLabel?: string } }) => typeof n.type === "string" && !!n.props.accessibilityLabel)
    .map((n: { props: { accessibilityLabel: string } }) => n.props.accessibilityLabel);

afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK: her alan ve düğme hangi bobinin olduğunu söyler; görünen etiket aynı kalır", () => {
  const u = render(panel());
  for (const name of ["Frekans (Hz)", "Duty (%)", "Faz (°)", "Süre (dk)", "Bobini başlat", "Bobini durdur"]) {
    expect(u.getAllByLabelText(`Bobin 4 · ${name}`).length).toBeGreaterThan(0);
    expect(u.queryByLabelText(name)).toBeNull();
  }
  expect(u.getByText("Frekans (Hz)")).toBeTruthy();
});

it("çalışırken «Uygula» ve «Durdur» da; İngilizcede de", async () => {
  await i18n.changeLanguage("en");
  const u = render(panel({ running: true }));
  expect(names(u)).toEqual(expect.arrayContaining(["Coil 4 · Update coil parameters", "Coil 4 · Stop coil", "Coil 4 · Frequency (Hz)"]));
});

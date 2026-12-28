// Author: mertaygn, cglrgrkn
/**
 * BG28 (V24) — bilgisayarda (1366 px) Seans Detayı'nın bobin tablosu pencereye sığmıyor, son sütunlar kesiliyordu ("Dona…").
 * Sütunların toplamı pencerenin iç genişliğini aşmaz; her başlık (TR + EN) ve en uzun değer kendi sütununa sığar.
 * Ölçü: yazıların 12 px'teki genişliği gerçek tarayıcıda ölçüldü (`MEASURED`); karakter sayısından kestirim "Bobin 1"in "Bobi…" diye
 * kesildiğini kaçırmıştı — bobin adının yanında renk noktası ve kendi kenar boşluğu da var.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api" } }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, render, waitFor } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { getDesign } from "@/theme/design";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { setWindow } from "@/components/domain/__tests__/windowSize";

beforeAll(() => setWindow(1280)); // tam tablo geniş pencerede

const store = { setItem: async () => undefined };
const run = (coil_id: number, extra: object = {}) => ({
  coil_id, started_epoch: 1_790_000_000, duration_seconds: 7199, frequency_hz: 100.5, duty_percent: 100, intensity_mt: 12.5, hw_type: "stm",
  summary: { field_avg: 12.34, temp_avg: 38.5, temp_max: 40.2 }, ...extra,
});
beforeEach(() => {
  mockApiGet.mockReset().mockImplementation(async (url: string, fb: unknown) =>
    /^\/history\/7\/details/.test(url) ? { session: { id: 7, patient_name: "Pamuk" }, coil_runs: [run(1), run(4), run(6)], sensor_samples: [] } : fb ?? null);
});
afterEach(async () => { await act(async () => { await dilSec("tr", store); }); });

type Node = { type: string; props: { style?: unknown; testID?: string; numberOfLines?: number }; children: (Node | string)[] | null };
const style = (n: Node) => StyleSheet.flatten(n.props.style as never) as Record<string, number>;
const text = (n: Node | string): string => (typeof n === "string" ? n : (n.children ?? []).map(text).join(""));
const cells = (row: Node) => (row.children ?? []).filter((c): c is Node => typeof c !== "string");
const rowWidth = (row: Node) => cells(row).reduce((sum, c) => sum + style(c).flexBasis, 0);
/** Tablonun satırları: ilk satır başlık. */
async function table(): Promise<Node[]> {
  const u = render(<SessionDetailModal visible sessionId={7} onClose={() => {}} />);
  await waitFor(() => expect(u.queryByTestId("seans-bobin-satiri-1")).not.toBeNull());
  let found: Node[] = [];
  const walk = (n: Node | string | (Node | string)[] | null) => {
    if (!n || typeof n === "string") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (cells(n).some((c) => c.props.testID === "seans-bobin-satiri-1")) found = cells(n);
    (n.children ?? []).forEach(walk);
  };
  walk(u.toJSON() as unknown as Node);
  return found;
}
/** Tarayıcıda ölçülen genişlik (Inter, 12 px). */
const MEASURED: Record<string, number> = {
  "Bobin": 34.1, "Coil": 23.2, "Başlangıç": 58.2, "Start": 29.5, "Süre": 27.5, "Duration": 51.2, "Frekans": 47.4, "Frequency": 63.2, "Duty": 28.6,
  "Alan şiddeti (kayıt)": 112, "Field strength (recorded)": 148, "Alan (ölçülen)": 82.9, "Field (measured)": 100.7, "Donanım": 52.9, "Hardware": 57.7,
  "Ort. °C": 40.2, "Avg. °C": 44.3, "Maks. °C": 53.4, "Max. °C": 46.6, "Bobin 1": 41.6, "Coil 1": 30.8, "Bobin 4": 45, "Coil 4": 34, "119 dk 59 sn": 71.8, "119 min 59 s": 71.3,
};
/** Listede olmayan kısa değer (sayı, birim): ölçülen en geniş oran 0,55 × punto ("≈12,34 mT" 59,3 px). */
const need = (t: string, font: number) => (MEASURED[t] ?? t.length * 0.55 * 12) * (font / 12);
const SCROLLBAR = 15; // Windows'ta içerik uzunsa pencerenin sağındaki dikey kaydırma çubuğu
const { layout, space } = getDesign({ phone: false, owner: false, large: false });
const inner = layout.reading - 2 - 2 * space.xl - SCROLLBAR;

it.each(["tr", "en"] as const)("KRİTİK (%s): tablo pencereye sığar; başlıklar ve değerler sütununda kesilmez", async (lang) => {
  await act(async () => { await dilSec(lang, store); });
  const [header, ...rows] = await table();
  expect(rowWidth(header)).toBeLessThanOrEqual(inner);
  for (const row of [header, rows[0], rows[1]]) {
    for (const c of cells(row)) {
      const s = style(c);
      const room = s.flexBasis - 2 * s.paddingHorizontal;
      expect({ text: text(c), fits: need(text(c), s.fontSize) <= room, clipped: c.props.numberOfLines }).toEqual({ text: text(c), fits: true, clipped: undefined });
    }
  }
});

it("satırların sütunları başlıkla aynı hizada; kabin sensörünün adı boş saat ve süre yerine yayılıp tam görünür", async () => {
  const [header, ...rows] = await table();
  // Aynı taban, aynı büyüme payı → satırlar ayrı kutu olsa da sütunlar aynı yerde başlar.
  const widths = (row: Node) => cells(row).map((c) => {
    const s = style(c);
    expect([s.flexGrow, s.flexShrink, s.minWidth, s.paddingHorizontal]).toEqual([s.flexBasis, 1, 0, space.sm]);
    return s.flexBasis;
  });
  expect(widths(rows[0])).toEqual(widths(header));
  const cabin = rows.find((r) => r.props.testID === "seans-kabin-sensoru-satiri")!;
  const [name] = cells(cabin);
  expect(text(name)).toBe("Kabin sensörü (MLX)");
  const h = widths(header);
  expect(widths(cabin)).toEqual([h.slice(0, 6).reduce((a, b) => a + b, 0), ...h.slice(6)]);
  expect(style(name).flexBasis).toBeGreaterThan(text(name).length * 0.6 * 12);
});

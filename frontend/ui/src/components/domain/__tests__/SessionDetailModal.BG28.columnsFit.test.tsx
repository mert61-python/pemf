// Author: mertaygn, cglrgrkn
/**
 * BG28 (V24) — bilgisayarda (1366 px) Seans Detayı'nın bobin tablosu pencereye sığmıyor, son sütunlar kesiliyordu ("Dona…").
 * Sütunların toplamı pencerenin iç genişliğini aşmaz; her başlık (TR + EN) ve en uzun değer kendi sütununa sığar.
 * Ölçü: Inter 12 px, karakter başına 0,5 × punto (ölçülen: "Alan şiddeti (kayıt)" 112 px = 0,47).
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
import { layoutMax, spacing } from "@/theme/tokens";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";

const store = { setItem: async () => undefined };
const run = (coil_id: number, extra: object = {}) => ({
  coil_id, started_epoch: 1_790_000_000, duration_seconds: 7199, frequency_hz: 100.5, duty_percent: 100, intensity_mt: 12.5, hw_type: "stm",
  summary: { field_avg: 12.34, temp_avg: 38.5, temp_max: 40.2 }, ...extra,
});
beforeEach(() => {
  mockApiGet.mockReset().mockImplementation(async (url: string, fb: unknown) =>
    /^\/history\/7\/details/.test(url) ? { session: { id: 7, patient_name: "Pamuk" }, coil_runs: [run(1), run(2), run(6)], sensor_samples: [] } : fb ?? null);
});
afterEach(async () => { await act(async () => { await dilSec("tr", store); }); });

type Node = { type: string; props: { style?: unknown; testID?: string; numberOfLines?: number }; children: (Node | string)[] | null };
const style = (n: Node) => StyleSheet.flatten(n.props.style as never) as Record<string, number>;
const text = (n: Node | string): string => (typeof n === "string" ? n : (n.children ?? []).map(text).join(""));
const cells = (row: Node) => (row.children ?? []).filter((c): c is Node => typeof c !== "string");
const rowWidth = (row: Node) => cells(row).reduce((sum, c) => sum + style(c).width, 0);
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
const SCROLLBAR = 15; // Windows'ta içerik uzunsa pencerenin sağındaki dikey kaydırma çubuğu
const inner = layoutMax.modal - 2 - 2 * spacing.lg - SCROLLBAR;

it.each(["tr", "en"] as const)("KRİTİK (%s): tablo pencereye sığar; başlıklar ve değerler sütununda kesilmez", async (lang) => {
  await act(async () => { await dilSec(lang, store); });
  const [header, ...rows] = await table();
  expect(rowWidth(header)).toBeLessThanOrEqual(inner);
  for (const row of [header, rows[0]]) {
    for (const c of cells(row)) {
      const s = style(c);
      const font = s.fontSize ?? 12;
      const room = (s.width - 2 * (s.paddingHorizontal ?? 0)) * (c.props.numberOfLines ?? 1);
      expect({ text: text(c), fits: text(c).length * 0.5 * font <= room }).toEqual({ text: text(c), fits: true });
    }
  }
});

it("satırların sütunları başlıkla aynı hizada; kabin sensörünün adı boş saat ve süre yerine yayılıp tam görünür", async () => {
  const [header, ...rows] = await table();
  const widths = (row: Node) => cells(row).map((c) => style(c).width);
  expect(widths(rows[0])).toEqual(widths(header));
  const cabin = rows.find((r) => r.props.testID === "seans-kabin-sensoru-satiri")!;
  const [name] = cells(cabin);
  expect(text(name)).toBe("Kabin sensörü (MLX)");
  const h = widths(header);
  expect(widths(cabin)).toEqual([h[0] + h[1] + h[2], ...h.slice(3, 7)]);
  expect(style(name).width).toBeGreaterThan(text(name).length * 0.6 * 12);
});

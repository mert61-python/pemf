// Author: mertaygn, cglrgrkn
/** 2.4.5 göz turu 2 (TEL 14, TEL Y5): bilgisayarda «Sonucu paylaş (PDF)» (paylaş simgeli) dosyayı Raporlar klasörüne kaydediyordu. Düğme yaptığını söyler. */
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async (_p: string, fb: unknown) => fb), apiPost: jest.fn() }));

import { render } from "@testing-library/react-native";
import { Platform } from "react-native";
import { AnalysisDetail } from "@/components/domain/AnalysisDetail";

const record = { id: 7, created_at: "2026-09-09T11:53:00", mode: "veterinarian", module_id: "landmark", module_label: "Ağrı", patient_name: "Mia", result_summary: "x" };
const Detail = AnalysisDetail as unknown as React.ComponentType<Record<string, unknown>>;
afterEach(() => jest.restoreAllMocks());

it.each([
  ["veterinarian", "web", "PDF olarak kaydet", / sonucunu PDF olarak kaydet$/],
  ["veterinarian", "android", "Sonucu paylaş (PDF)", / sonucunu paylaş$/],
  ["pet_owner", "web", "Veteriner için rapor kaydet", / sonucunu PDF olarak kaydet$/],
  ["pet_owner", "android", "Veterinere gönder", / sonucunu paylaş$/],
] as const)("%s, %s → «%s»", (mode, os, label, spoken) => {
  mockMode = mode;
  jest.replaceProperty(Platform, "OS", os);
  const u = render(<Detail record={record} onShare={jest.fn()} onDelete={jest.fn()} />);
  expect(u.getByText(label)).toBeTruthy();
  expect(u.getByTestId("ai-paylas-7").props.accessibilityLabel).toMatch(spoken);
});

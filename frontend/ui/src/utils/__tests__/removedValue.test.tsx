// Author: mertaygn, cglrgrkn
/**
 * TG2e'nin kalanı — saklama süresi dolmuş eski kayıtta ham "[REDACTED]" / "[ANONIM]" yazıyordu. Ad ve not gösteren her parça ne olduğunu söyler;
 * işaret ekranda, ekran okuyucuda ve düzenleme kutusunda görünmez.
 */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: true, isResearcher: false }) }));
const mockDetails = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: () => mockDetails(), apiPost: jest.fn(), platformAlert: jest.fn() }));

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { RecentAnalysesList } from "@/components/ai/RecentAnalyses";
import { AnalysisDetail } from "@/components/domain/AnalysisDetail";
import { AnalysisHistoryRow } from "@/components/domain/AnalysisHistoryRow";
import { SonAnalizlerKarti, SonDeneylerKarti } from "@/components/domain/HomeCards";
import { PastSessionPanel } from "@/components/domain/PastSessionPanel";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { SessionHistoryRow } from "@/components/domain/SessionHistoryRow";
import { SessionNoteDialog } from "@/components/domain/SessionNoteDialog";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import type { AnalysisRecord } from "@/utils/analysisRecord";
import { adVeSahip, sahipYazisi } from "@/utils/patientIdentity";
import { isRemoved, nameText, noteText, valueOr } from "@/utils/removedValue";

const NAME = i18n.t("hasta.kart.adSilindi");
const NOTE = i18n.t("hasta.gozlem.notSilindi");
const no = jest.fn();
beforeEach(() => { mockMode = "veterinarian"; });
afterEach(() => setWindow(750, 1334, 2));

it("işaret okunur söze döner; ad, not ve boş değer aynen kalır", () => {
  const t = i18n.t;
  expect(["[REDACTED]", " [ANONIM] ", "Pamuk", "", null, undefined].map(isRemoved)).toEqual([true, true, false, false, false, false]);
  expect(["[REDACTED]", "[ANONIM]", " Pamuk ", null].map((x) => nameText(t, x))).toEqual([NAME, NAME, "Pamuk", ""]);
  expect(["[REDACTED]", "[ANONIM]", " uyudu ", undefined].map((x) => noteText(t, x))).toEqual([NOTE, NOTE, "uyudu", ""]);
  expect(["[REDACTED]", "", null, "Pamuk"].map((x) => valueOr(x, "hasta"))).toEqual(["hasta", "hasta", "hasta", "Pamuk"]);
  expect([NAME, NOTE]).toEqual(["Ad silindi", "Not silindi"]);
});

it("sahibin silinmiş adı hiç yazılmaz", () => {
  expect([sahipYazisi(i18n.t, "[REDACTED]", "veterinarian"), sahipYazisi(i18n.t, "[ANONIM]", "researcher")]).toEqual(["", ""]);
  expect(adVeSahip("Pamuk", "[REDACTED]", "veterinarian")).toBe("Pamuk");
});

describe.each(["[REDACTED]", "[ANONIM]"])("KRİTİK: %s ekrana çıkmaz", (mark) => {
  const session = {
    id: 7, patient_name: mark, patient_owner: mark, operator_name: mark, patient_notes: mark, session_date: "2021-01-05", start_time: "10:00:00", end_time: "10:20:00",
    session_status: "completed", treatment_mode: "Manuel", frequency_hz: 50, duration_minutes: 20,
  };
  const record = {
    id: 7, created_at: "2021-01-05T10:00:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: mark, operator_email: "a@x.com",
    input_type: "image", result_summary: "FGS 2/10", result_detail: { fgs_total: 2 }, confidence: 0.8, review_status: "",
  } as unknown as AnalysisRecord;
  const list = <T,>(x: T) => ({ tur: "tamam" as const, liste: [x], hamBos: false });
  const detail = () => (
    <AnalysisDetail record={record} identity="a@x.com" operator="" menu={false} deleting={false} onDelete={no} onShare={no} saved={false} reviewing={false}
      onReview={async () => true} onDraft={no} earlierErrorText={() => ""} onRetryEarlier={no} />
  );
  const row = { onPress: no, onDetails: no, onNote: no, onPdf: no, onDelete: no };
  const parts: [string, number, () => React.ReactElement, string[]][] = [
    ["Geçmiş satırı", 1280, () => <SessionHistoryRow session={session} {...row} />, [NAME]],
    ["Geçmiş satırı (telefon)", 360, () => <SessionHistoryRow session={session} {...row} />, [NAME]],
    ["seansın sağdaki özeti", 1280, () => <PastSessionPanel session={session} onNote={no} onDetails={no} onPdf={no} onCsv={no} />, [NAME, NOTE]],
    ["not penceresi", 1280, () => <SessionNoteDialog session={session} identity="a@x.com" onClose={no} onSaved={no} />, [NAME]],
    ["Ana Ekran'da son deneyler", 1280, () => <SonDeneylerKarti kimlikIstemi="" onTumu={no} durum={list(session)} />, [NAME]],
    ["Ana Ekran'da son analizler", 1280, () => <SonAnalizlerKarti kimlikIstemi="" onTumu={no} durum={list(record)} />, [NAME]],
    ["son analizler listesi", 1280, () => <RecentAnalysesList title="Son" allLabel="Tümü" onAll={no} records={[record]} lookup={() => undefined} />, [NAME]],
    ["analiz satırı", 1280, () => <AnalysisHistoryRow record={record} owner={false} deleting={false} onPress={no} onPdf={no} onDelete={no} />, [NAME]],
    ["analiz satırı (telefon)", 360, () => <AnalysisHistoryRow record={record} owner={false} deleting={false} onPress={no} onPdf={no} onDelete={no} />, [NAME]],
    ["analizin ayrıntısı", 1280, detail, [NAME]],
    ["hayvan sahibinin sonucu", 1280, () => { mockMode = "pet_owner"; return detail(); }, [NAME]],
  ];

  it.each(parts)("%s", (_name, width, part, texts) => {
    setWindow(width);
    render(part());
    for (const id of ["gecmis-diger-7", "ai-diger-7"]) if (screen.queryByTestId(id)) fireEvent.press(screen.getByTestId(id)); // menünün başlığı da adı yazar
    const shown = JSON.stringify(screen.toJSON());
    expect(shown).not.toContain(mark);
    for (const text of texts) expect(shown).toContain(text);
  });

  it.each([360, 1280])("Seans Detayı (%s px)", async (width) => {
    setWindow(width);
    mockDetails.mockResolvedValue({ session, sensor_samples: [], coil_runs: [] });
    render(<SessionDetailModal visible sessionId={7} onClose={no} onPdf={no} />);
    await act(async () => {});
    const shown = JSON.stringify(screen.toJSON());
    expect(shown).not.toContain(mark);
    expect([shown.includes(NAME), shown.includes(NOTE)]).toEqual([true, true]);
  });

  it("not kutusu boş açılır", () => {
    render(<SessionNoteDialog session={session} identity="a@x.com" onClose={no} onSaved={no} />);
    expect(screen.getByTestId("gecmis-not-kutu-7").props.value).toBe("");
  });
});

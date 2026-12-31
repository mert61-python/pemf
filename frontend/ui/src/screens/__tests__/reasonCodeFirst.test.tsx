// Author: mertaygn, cglrgrkn
/**
 * Kimlik veritabanı arızası ve termal olmayan kare sunucunun koduyla tanınır (`X-PEMF-Neden`: `identity_db`, `thermal_mismatch`). Kod
 * göndermeyen 2.4.4 sunucusunda cümlenin ön eki yedektir: telefon uygulaması bilgisayardan önce güncellenebilir (2.4.5 #A6).
 */
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: (...a: unknown[]) => mockPost(...a), setOperatorToken: jest.fn(), platformConfirm: jest.fn(), platformAlert: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/components/domain/OperatorSwitcher", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { OperatorSwitcher: () => <T>HEKİM SEÇİCİ</T> };
});

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ObservationNotesModal } from "@/components/domain/ObservationNotesModal";
import { OperatorProvider, useOperator } from "@/context/OperatorContext";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { refuse } from "@/services/__tests__/httpRefusal";
import { canliKareDurumu } from "@/utils/liveFrame";
import { kimlikDbOkunamiyorMetni } from "@/utils/patientScope";

type Opts = Parameters<typeof refuse>[0];
/** [ad, cümle, kod, kimlik veritabanı arızası mı] */
const CASES: [string, string, string | null, boolean][] = [
  ["kod var, cümle değişmiş", "Kimlik kayıtları açılamadı.", "identity_db", true],
  ["kod yok (2.4.4), ön ek tutuyor", "Cihazın kimlik veritabanı okunamıyor — yeniden açın.", null, true],
  ["kod yok (2.4.4), İngilizce ön ek", "The device's identity database cannot be read — reopen the app.", null, true],
  ["başka neden", "Önce hekim seçin.", null, false],
];
const settle = () => act(async () => {});
beforeEach(() => { mockGet.mockReset().mockResolvedValue(null); mockPost.mockReset().mockResolvedValue(null); });

describe.each(CASES)("%s", (_n, detail, code, broken) => {
  it("hekim listesi (503)", async () => {
    mockGet.mockImplementation(async (_p: string, fallback: unknown, o: Opts) => { refuse(o, 503, detail, code); return fallback; });
    const Probe = () => <Text testID="p">{String(useOperator().kimlikDbOkunamiyor)}</Text>;
    const u = render(<OperatorProvider><Probe /></OperatorProvider>);
    await settle();
    expect(u.getByTestId("p").props.children).toBe(String(broken));
  });

  it("gözlem notu (428): arızada hekim seçici gösterilmez", async () => {
    mockPost.mockImplementation(async (_p: string, _b: unknown, fallback: unknown, o: Opts) => { refuse(o, 428, detail, code); return fallback; });
    const u = render(<ObservationNotesModal visible session={{ patientName: "Rex", mode: "Manuel" } as never} onClose={() => undefined} />);
    fireEvent.changeText(u.getByLabelText("Gözlem notları"), "iyi");
    await act(async () => { fireEvent.press(u.getByText("Kaydet")); });
    expect(u.getByText(detail)).toBeTruthy();
    expect(u.queryByText("HEKİM SEÇİCİ") === null).toBe(broken);
  });

  it("önceki değerlendirmeler (428)", async () => {
    const record = { id: 7, created_at: "2026-12-21T11:53:00", mode: "veterinarian", module_id: "m", module_label: "Modül", patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", result_summary: "özet-7", review_history_count: 2 };
    mockGet.mockImplementation(async (path: string, fallback: unknown, o: Opts) => {
      if (path === "/ai/log/7") { refuse(o, 428, detail, code); return fallback; }
      if (path === "/operators") return { ok: true, data: [] };
      return path.startsWith("/ai/log") ? { status: "success", data: [record] } : fallback;
    });
    const u = render(<OperatorProvider><AiHistoryScreen /></OperatorProvider>);
    await settle();
    await act(async () => { fireEvent.press(u.getByTestId("ai-ac-7")); });
    await settle();
    expect(u.queryByText(kimlikDbOkunamiyorMetni()) !== null).toBe(broken);
  });
});

it("hekim listesi: gövdesiz 503 (sunucu daha açılıyor) kimlik veritabanı arızası sayılmaz", async () => {
  mockGet.mockImplementation(async (_p: string, fallback: unknown, o: Opts) => { refuse(o, 503); return fallback; });
  const Probe = () => <Text testID="p">{String(useOperator().kimlikDbOkunamiyor)}</Text>;
  const u = render(<OperatorProvider><Probe /></OperatorProvider>);
  await settle();
  expect(u.getByTestId("p").props.children).toBe("false");
});

it.each<[string, string, string, string | null, boolean]>([
  ["kod var, cümle değişmiş", "/vision/thermal", "Bu kare termal değil, yeniden çekin.", "thermal_mismatch", true],
  ["kod yok (2.4.4)", "/vision/thermal", "Bu görüntü termal kamera görüntüsüne benzemiyor.", null, true],
  ["başka kod", "/vision/thermal", "Görüntü çok karanlık.", "goruntu_karanlik", false],
  ["başka modül", "/vision/landmark", "Bu kare termal değil, yeniden çekin.", "thermal_mismatch", false],
])("canlı kare, %s: termal kamera ipucu", (_n, endpoint, detail, code, hint) => {
  const plain = canliKareDurumu("/vision/landmark", false, 422, { detail }).metin;
  expect(canliKareDurumu(endpoint, false, 422, { detail }, code).metin !== plain).toBe(hint);
});

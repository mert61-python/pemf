/**
 * R4-D.2 (istem 120 R2 · 2.4.1 R4 mercek D, ORTA): Doğrula karesinde plaka yanlış ayrılınca sunucu iletisi (`ai.kalibrasyon.plakaGeometri`)
 * "'Yeniden çek'e basın" diyordu — kartta böyle bir düğme YOK. SÖZLEŞME: iletide tırnak içinde anılan düğme, ileti görünürken kartta
 * GERÇEKTEN bir düğme (accessibilityRole="button") olarak durur ve basılınca yeni kare alınır. İleti metni sunucunun GERÇEK kataloğundan
 * (`backend/server/src/pemf_backend/i18n/<dil>.json`) — sözleşme kopya metne değil kaynağa bağlı. Pytest eşi `backend/server/tests/test_R4D2_ileti_DUGME_adi_arayuzde_VAR.py`.
 */
import { act, fireEvent, render } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import i18n from "i18next";
import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUNUCU_TR = require("../../../../../../backend/server/src/pemf_backend/i18n/tr.json");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUNUCU_EN = require("../../../../../../backend/server/src/pemf_backend/i18n/en.json");

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 4.1, zaman: "2026-12-18T10:00:00+0300", sonOynama: null };
const DURUM = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-18T09:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const KARE = { kareKimligi: "k1", genislik: 1280, yukseklik: 720, image_base64: "QUJD" };

const doldur = (s: string) => s.replace("{{uzun}}", "97").replace("{{kisa}}", "60");
const tirnakli = (s: string) => Array.from(s.matchAll(/'([^']{3,60})'/g), (m) => m[1]);

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset();
});

async function geometriReddiKaresi(metin: string) {
  mockPost.mockResolvedValue({ ...KARE, plaka: { bulundu: false, kuyuSayisi: 0, kareSayisi: 4, neden: "geometri", olcu: { uzunMm: 97, kisaMm: 60 }, metin } });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  { const d = servisteBul(e, "kabin-kalibrasyonu-dogrula-baslat"); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
  return e;
}

describe.each([
  ["tr", SUNUCU_TR],
  ["en", SUNUCU_EN],
])("R4-D.2 %s", (dil, sunucu) => {
  beforeEach(async () => { await act(async () => { await i18n.changeLanguage(dil); }); });
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("KRİTİK: plaka geometri iletisinin söylediği düğme ileti görünürken kartta VAR ve basınca yeni kare alınır", async () => {
    const metin = doldur(sunucu.ai.kalibrasyon.plakaGeometri);
    const e = await geometriReddiKaresi(metin);
    expect(e.getByTestId("kabin-kalibrasyonu-plaka-yok").props.children).toBe(metin);
    const adlar = tirnakli(metin);
    expect(adlar).toHaveLength(1);
    const dugme = e.getByRole("button", { name: adlar[0] });
    const once = mockPost.mock.calls.length;
    await act(async () => { fireEvent.press(dugme); });
    await act(async () => {});
    expect(mockPost.mock.calls.length).toBe(once + 1);
    expect(String(mockPost.mock.calls[once][0])).toContain("/ai/pro/kalibrasyon/kare");
  });
});

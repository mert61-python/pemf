// Author: mertaygn, cglrgrkn
/**
 * OF1 e(i) (istem 64) · Y321 · KRİTİK — otomatik kart güncellemesi gerekli ama yapılamıyor: yakıcı yok (`FW-YAKICI`) / ST-Link yok
 * (`FW-STLINK`). Backend uygulamayı GERİ ALMAZ (BEKLE) ve canlı durumda `kartGuncelleme` yayınlar; bu bant EYLEMİ seçili dilde söyler
 * (metin arayüz kataloğunda — sunucu metnine göre dallanılmaz). Paket bandı (FW-PAKET / FW-KIMLIK) varsa O önce gelir; bilinmeyen kod
 * bant çizmez. Bant hiçbir şeyi KAPILAMAZ (ACİL DURDUR her koşulda erişilebilir).
 */
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot }),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { StmCompatBand, stmUyumBandiMetni } from "@/components/domain/StmCompatBand";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

/** Ekranda destek kodu bölünmez tireyle yazar (GK6 YENİ-C7). */
const onScreen = (text: string) => text.replace("FW-", "FW\u2011");
const depo = { setItem: async () => undefined };
// OF1c c · Y347: bant geçici yolu söyler (ST'nin STM32CubeProgrammer'ı, st.com)
const YAKICI_TR =
  "Cihaz kartının yazılımı güncellenmeli ama kart yazılımı yakıcısı bulunamadı. Uygulamayı güncelleyin ya da yeniden kurun; olmazsa ST'nin STM32CubeProgrammer programını st.com'dan kurup uygulamayı yeniden açın; sorun sürerse teknik desteği arayın (kod: FW-YAKICI).";
const STLINK_TR =
  "Cihaz kartının yazılımı güncellenmeli ama karta bağlanılamadı (ST-Link bulunamadı ya da sürücüsü kurulu değil). Kartın USB kablosunu denetleyip uygulamayı yeniden açın; sorun sürerse teknik desteği arayın (kod: FW-STLINK).";
const YAKICI_EN =
  "The device board's firmware needs an update, but the firmware programmer was not found. Update or reinstall the app; if that does not help, install ST's STM32CubeProgrammer from st.com and reopen the app; if the problem persists, call technical support (code: FW-YAKICI).";
const STLINK_EN =
  "The device board's firmware needs an update, but the board could not be reached (no ST-Link found, or its driver is not installed). Check the board's USB cable and reopen the app; if the problem persists, call technical support (code: FW-STLINK).";
const K1_TR = "Cihaz kartının yazılımı bu uygulama sürümüyle uyumsuz — bobinler çalışmaz. Teknik desteği arayın (kod: FW-PAKET).";

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("KRİTİK OF1 e(i): kart güncellemesi yapılamıyor bandı", () => {
  it("Türkçe: FW-YAKICI / FW-STLINK sarı bant, eylem metni katalogdan; teknik ayrıntı açılınca görünür", () => {
    mockSnapshot = { stm: "online", stmUyum: null, kartGuncelleme: { kod: "FW-YAKICI", ayrinti: " yakıcı bulunamadı (PATH) " } };
    const b = stmUyumBandiMetni(null, mockSnapshot.kartGuncelleme as never);
    expect(b).toEqual({ tur: "sari", mesaj: YAKICI_TR, ayrinti: "yakıcı bulunamadı (PATH)" });
    const u = render(<StmCompatBand />);
    expect(u.getByText(onScreen(YAKICI_TR))).toBeTruthy();
    expect(u.getByTestId("stm-uyum-bandi")).toBeTruthy();
    fireEvent.press(u.getByText("Teknik ayrıntı (destek için)"));
    expect(u.getByText("yakıcı bulunamadı (PATH)")).toBeTruthy();
    expect(stmUyumBandiMetni(undefined, { kod: "FW-STLINK" })).toEqual({ tur: "sari", mesaj: STLINK_TR, ayrinti: "" });
  });

  it("İngilizce (bayrak açık): iki kod da İngilizce; Türkçe görünmez", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => {
      await dilSec("en", depo);
    });
    mockSnapshot = { stm: "online", kartGuncelleme: { kod: "FW-STLINK", ayrinti: "ST-Link listesi boş" } };
    const u = render(<StmCompatBand />);
    expect(u.getByText(onScreen(STLINK_EN))).toBeTruthy();
    expect(u.queryByText(onScreen(STLINK_TR))).toBeNull();
    expect(stmUyumBandiMetni(null, { kod: "FW-YAKICI", ayrinti: "x" })?.mesaj).toBe(YAKICI_EN);
  });

  it("öncelik: paket bandı (FW-PAKET) varsa o; bilinmeyen kod / kod yok / eski sunucu (alan yok) → bant YOK", () => {
    expect(stmUyumBandiMetni({ uyumlu: false, kod: "FW-PAKET", mesaj: K1_TR }, { kod: "FW-YAKICI" })?.mesaj).toBe(K1_TR);
    expect(stmUyumBandiMetni({ uyumlu: true, kod: null }, { kod: "FW-YAKICI" })?.mesaj).toBe(YAKICI_TR);
    // paket kolları `if (u)` bloğuna taşındı — sarı kolun bilinmeyen kodu (sunucu metni / boşsa yedek) AYNEN
    expect(stmUyumBandiMetni({ uyumlu: null, kod: "FW-X", mesaj: "Sunucu sarı" }, { kod: "FW-YAKICI" })?.mesaj).toBe("Sunucu sarı");
    expect(stmUyumBandiMetni({ uyumlu: null, kod: "FW-X", mesaj: " " })?.mesaj).toContain("SİYAH sıfırlama");
    expect(stmUyumBandiMetni(null, { kod: "FW-BILINMEYEN" } as never)).toBeNull();
    expect(stmUyumBandiMetni(null, { kod: null })).toBeNull();
    expect(stmUyumBandiMetni(null, null)).toBeNull();
    expect(stmUyumBandiMetni(null)).toBeNull();
    mockSnapshot = { stm: "online", kartGuncelleme: { kod: null, ayrinti: "" } };
    const u = render(<StmCompatBand />);
    expect(u.queryByTestId("stm-uyum-bandi")).toBeNull();
  });
});

// Author: mertaygn, cglrgrkn
/** TG2e (tasarım s. 35) — Geçmiş'te seçilen seansın sağdaki özeti: bilinen alanlar yazılır, bilinmeyen satır çizilmez; Not · PDF · CSV · ayrıntı. */
let mockMode = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { PastSessionPanel } from "@/components/domain/PastSessionPanel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const on = { onNote: jest.fn(), onDetails: jest.fn(), onPdf: jest.fn(), onCsv: jest.fn() };
const SESSION = {
  id: 7, patient_name: "Karabaş", patient_owner: "Murat", session_date: "2026-12-26", start_time: "16:40:00", end_time: "17:00:12", session_status: "completed",
  baslatma_turu: "toplu", treatment_mode: "Manuel", target_condition: "Ödem Azaltma", frequency_hz: 50, duration_minutes: 20, treatment_duration: "20",
  operator_name: "Dr. Elif", patient_notes: "Sakin.",
};
const draw = (session: object) => render(<PastSessionPanel session={session} {...on} />);
const has = (text: string) => screen.queryAllByText(text).length;

it("KRİTİK: tarih, saat aralığı, süre, ayar, başlatma, operatör, durum ve not yazılır; hedef iki kez yazılmaz", () => {
  draw(SESSION);
  for (const text of ["Karabaş", "26.12.2026", "16:40 – 17:00", "20 dk", T("seans.detay.baslatmaToplu"), "Dr. Elif", T("seans.durum.completed"), "Sakin."]) expect([text, has(text)]).toEqual([text, 1]);
  expect(screen.getAllByText(/Ödem/)).toHaveLength(1);
  expect(screen.getByText(/Murat/)).toBeTruthy();
});

it("düğmeler: Not, PDF, CSV ve bobin ayrıntısı kendi işini yapar", () => {
  draw(SESSION);
  for (const [id, f] of [["not", on.onNote], ["pdf", on.onPdf], ["csv", on.onCsv], ["ayrinti", on.onDetails]] as const) {
    fireEvent.press(screen.getByTestId(`gecmis-ozet-${id}`));
    expect([id, f.mock.calls.length]).toEqual([id, 1]);
  }
});

it("KARŞIT: bilinmeyen alanın satırı yok; süren seansta bitiş saati uydurulmaz", () => {
  draw({ id: 8, patient_name: "Mia", session_date: "2026-12-26", start_time: "16:40", session_status: "active" });
  expect(has("16:40")).toBe(1);
  for (const key of ["kontrol.sinir.sure", "seans.detay.mod", "seans.detay.baslatma", "seans.detay.bobinAyari", "seans.detay.surusAmaci", "hesap.terim.hekim.baslik", "hasta.gozlem.notlar"]) expect([key, has(T(key))]).toEqual([key, 0]);
});

it("bobin ayarlı ve AI Pro seansın başlatma adı, bobin ayarı ve sürüş amacı", () => {
  const range = { frequency: [76, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 4] };
  const u = draw({ ...SESSION, baslatma_turu: "bobin", bobin_ayar_araligi: range });
  expect([has(T("seans.detay.baslatmaBobin")), has(T("seans.detay.bobinAyari"))]).toEqual([1, 1]);
  u.rerender(<PastSessionPanel session={{ ...SESSION, baslatma_turu: "ai_pro", odak_amac: "en_yuksek" }} {...on} />);
  expect([has(T("seans.gecmis.rozetAiPro")), has(T("seans.detay.surusAmaci"))]).toEqual([1, 1]);
  // GK6 YENİ-B3: mod yazısı türün adıyla başlıyorsa Başlatma satırı onu yinelemez.
  u.rerender(<PastSessionPanel session={{ ...SESSION, baslatma_turu: "ai_pro", treatment_mode: "AI Pro · Kedi · Böbrek" }} {...on} />);
  expect([has(T("seans.gecmis.rozetAiPro")), has(T("seans.detay.baslatma"))]).toEqual([0, 0]);
});

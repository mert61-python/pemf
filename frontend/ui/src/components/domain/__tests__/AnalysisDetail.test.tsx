// Author: mertaygn, cglrgrkn
/** TG2e (tasarım s. 40, 121) — basılan yapay zekâ sonucunun ayrıntısı: hekimde bilgiler, ölçülen değerler ve değerlendirme; hayvan sahibinde sade sonuç. */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }) }));
const mockFolder = jest.fn();
jest.mock("@/services/reportFolder", () => ({ raporDugmesiEtiketi: () => "Veterinere gönder", raporKlasorunuAc: () => mockFolder() }));

import React from "react";
import { ActivityIndicator } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { AiReviewControls } from "@/components/domain/AiReviewControls";
import { AnalysisDetail, type AnalysisDetailProps } from "@/components/domain/AnalysisDetail";
import type { AnalysisRecord } from "@/utils/analysisRecord";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const record = (extra: Partial<AnalysisRecord> = {}): AnalysisRecord => ({
  id: 7, created_at: "2026-12-26T17:10:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Boncuk", operator_email: "a@x.com",
  input_type: "image", result_summary: "FGS 2/10 (hafif)", result_detail: { fgs_total: 2 }, confidence: 0.82, review_status: "", ...extra,
});
const props = (extra: Partial<AnalysisDetailProps> = {}): AnalysisDetailProps => ({
  record: record(), identity: "a@x.com", operator: "Deniz Örnek", menu: false, deleting: false, onDelete: jest.fn(), onShare: jest.fn(), saved: false, reviewing: false,
  onReview: jest.fn(async () => true), onDraft: jest.fn(), earlierErrorText: (e) => `neden:${e}`, onRetryEarlier: jest.fn(), ...extra,
});
const shown = (): string => JSON.stringify(screen.toJSON());
const order = (...parts: string[]) => parts.map((x) => shown().indexOf(x));
beforeEach(() => { mockMode = "veterinarian"; mockFolder.mockClear(); });

it("hekimde panel: puan, tarih, hekimin adı, girdi, güven; aynı profilde yapılan kayıtta profil satırı yok", () => {
  render(<AnalysisDetail {...props()} />);
  for (const text of [
    "Yüz Ağrısı — Boncuk", T("ai.fgs.hafif.baslik", { s: 2 }), T("seans.detay.tarih"), "26.12.2026 17:10", T("hesap.terim.hekim.baslik"), "Deniz Örnek",
    T("ai.gecmis.girdi"), "Görüntü", T("ai.pro.metrik.guven"), "%82", T("ai.gecmis.hekimDegerlendirmesi"),
  ]) expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText(T("ai.gecmis.profil"))).toBeNull();
});

it.each([["pet_owner", "ai.gecmis.modEvcil"], ["researcher", "kabuk.mod.arastirmaKisa"], ["garip-kip", ""]])("başka profilde (%s) yapılan kayıtta profil yazar", (mode, key) => {
  render(<AnalysisDetail {...props({ record: record({ mode }) })} />);
  expect(screen.getByText(T("ai.gecmis.profil"))).toBeTruthy();
  expect(screen.getByText(key ? T(key) : mode)).toBeTruthy();
});

it("araştırmada kişi 'Araştırmacı'dır; veteriner profilinde yapılan kayıt da adıyla yazılır; güveni ve girdisi olmayan kayıtta o satırlar yok", () => {
  mockMode = "researcher";
  render(<AnalysisDetail {...props({ record: record({ confidence: null, input_type: "", module_label: "", module_id: "", patient_name: "" }) })} />);
  for (const key of ["hesap.terim.arastirmaci.baslik", "ai.gecmis.arastirmaciDegerlendirmesi", "kabuk.mod.veterinerKisa"]) expect(screen.getByText(T(key))).toBeTruthy();
  expect(screen.getByText("AI")).toBeTruthy(); // başlıkta boşta kalan ayraç yok
  expect([screen.queryByText(T("ai.pro.metrik.guven")), screen.queryByText(T("ai.gecmis.girdi"))]).toEqual([null, null]);
});

it("bilinmeyen girdi tipi ham yazılır", () => {
  render(<AnalysisDetail {...props({ record: record({ input_type: "garip-girdi" }) })} />);
  expect(screen.getByText("garip-girdi")).toBeTruthy();
});

it("ölçülen değerler 'Ayrıntı'nın içindedir, basınca açılıp kapanır; ölçüm yoksa söylenir", () => {
  const u = render(<AnalysisDetail {...props({ record: record({ result_detail: { n_wells: 12 } }) })} />);
  const button = () => screen.getByTestId("ai-olcumler-7");
  expect([button().props.accessibilityState.expanded, screen.queryByText("12")]).toEqual([false, null]);
  fireEvent.press(button());
  expect([button().props.accessibilityState.expanded, screen.queryByText("12") !== null]).toEqual([true, true]);
  u.rerender(<AnalysisDetail {...props({ record: record({ result_detail: {} }) })} />);
  expect([screen.queryByTestId("ai-olcumler-7"), screen.queryByText(T("ai.gecmis.ekDetayYok")) !== null]).toEqual([null, true]);
});

it("KRİTİK (UX-104): satırın altında paylaş ve ⋮ en üstte, sonuç başlığı yinelenmez; panelde paylaş dipte", () => {
  const u = render(<AnalysisDetail {...props({ inline: true, menu: true })} />);
  const [share, more, date] = order("ai-paylas-7", "ai-diger-7", "26.12.2026 17:10");
  expect([share >= 0, more > share, date > more]).toEqual([true, true, true]);
  expect(screen.queryByText(T("ai.fgs.hafif.baslik", { s: 2 }))).toBeNull();
  u.rerender(<AnalysisDetail {...props()} />);
  const [shareBelow, dateAbove] = order("ai-paylas-7", "26.12.2026 17:10");
  expect(shareBelow).toBeGreaterThan(dateAbove);
  expect(screen.queryByTestId("ai-diger-7")).toBeNull();
});

it("puansız kayıt satırın altında açılınca başlık alanı çizilmez; panelde kayıttaki sonuç yazar", () => {
  const plain = record({ result_detail: {}, result_summary: "Mutlu · %91" });
  const u = render(<AnalysisDetail {...props({ inline: true, record: plain })} />);
  expect(screen.queryByText("Mutlu · %91")).toBeNull();
  u.rerender(<AnalysisDetail {...props({ record: plain })} />);
  expect(screen.getByText("Mutlu · %91")).toBeTruthy();
});

it("paylaş, silme ve klasör düğmeleri; klasör yalnız kaydedilince", () => {
  const p = props({ menu: true });
  const u = render(<AnalysisDetail {...p} />);
  expect(screen.queryByTestId("ai-klasoru-ac-7")).toBeNull();
  fireEvent.press(screen.getByTestId("ai-paylas-7"));
  fireEvent.press(screen.getByTestId("ai-diger-7"));
  fireEvent.press(screen.getByLabelText(T("ai.gecmis.kaydiSilEtiketi", { ad: "Yüz Ağrısı" })));
  expect([jest.mocked(p.onShare).mock.calls.length, jest.mocked(p.onDelete).mock.calls.length]).toEqual([1, 1]);
  u.rerender(<AnalysisDetail {...p} saved />);
  fireEvent.press(screen.getByTestId("ai-klasoru-ac-7"));
  expect(mockFolder).toHaveBeenCalledTimes(1);
});

it("KRİTİK: hayvan sahibinde yalnız sade sonuç, puan, tarih ve veterinere gönder; hekim alanları yok; doğrulanamayan yüz söylenir", () => {
  mockMode = "pet_owner";
  const u = render(<AnalysisDetail {...props({ record: record({ result_detail: { fgs_total: 2, nokta_gorunurlugu_dogrulanmadi: true } }), menu: true })} />);
  for (const text of [T("ai.hayvanSahibi.ozet.hafif"), "Ağrı puanı · Boncuk · 26.12.2026 17:10", "Ağrı puanı", "Veterinere gönder", T("ai.hayvanSahibi.noktaUyarisi"), T("ai.ses.onDegerlendirmeNotu")]) expect(screen.getByText(text)).toBeTruthy();
  expect([screen.queryByText("Deniz Örnek"), screen.queryByText("%82"), screen.queryByTestId("ai-olcumler-7")]).toEqual([null, null, null]);
  expect(u.UNSAFE_queryAllByType(AiReviewControls)).toHaveLength(0);
  u.rerender(<AnalysisDetail {...props({ record: record({ result_detail: {}, result_summary: "Mutlu", patient_name: "" }) })} />);
  expect([screen.queryByText("Ağrı puanı"), screen.queryByTestId("ai-nokta-uyarisi-7")]).toEqual([null, null]);
  expect(screen.getByText("Ağrı puanı · 26.12.2026 17:10")).toBeTruthy();
  expect(screen.getAllByText("Mutlu")).toHaveLength(1); // başlıkta yazan özet yinelenmez
  // BG100: yüzü bulunamayan kayıtta "ön değerlendirmedir" denmez, karar hekime bırakılır.
  expect([T("ai.hayvanSahibi.kararHekimin"), T("ai.ses.onDegerlendirmeNotu")].map((x) => screen.queryByText(x) !== null)).toEqual([true, false]);
  // BG47: başlık günlük dilde ve olasılığı sözle; altında uzman adı, yüzde yok; Kedim'deki çekince yazar.
  u.rerender(<AnalysisDetail {...props({ record: record({ module_id: "disease", result_summary: "Gastroenterit (%74)", result_detail: { results: [{ disease: "Gastroenteritis", probability: 0.74 }] } }) })} />);
  expect([`${T("ai.hastalik.aciklama.gastroenterit")} · ${T("ai.hastalik.olasilik.olasi")}`, "Gastroenterit", T("ai.ses.onDegerlendirmeNotu")].map((x) => screen.queryByText(x) !== null)).toEqual([true, true, true]);
  expect(shown()).not.toMatch(/%\s?\d/);
});

it("KRİTİK: önceki değerlendirmeler yüklenir, okunur ya da nedeni ve 'Tekrar Dene' ile söylenir; hiç yoksa bölüm çizilmez", () => {
  const counted = record({ review_history_count: 1 });
  const u = render(<AnalysisDetail {...props()} />);
  const title = () => screen.queryByText(T("ai.gecmis.oncekiDegerlendirmeler", { adet: 1 }));
  expect(title()).toBeNull();
  for (const earlier of [undefined, "yukleniyor"] as const) {
    u.rerender(<AnalysisDetail {...props({ record: counted, earlier })} />);
    expect([title() !== null, u.UNSAFE_queryAllByType(ActivityIndicator).length]).toEqual([true, 1]);
  }
  u.rerender(<AnalysisDetail {...props({ record: counted, earlier: [
    { status: "rejected", note: "bulanık", reviewed_by: "b@x.com", reviewed_at: "2026-12-26T18:00:00" }, { status: "garip" as never },
  ] })} />);
  expect(screen.getByText(`${T("ai.pro.degerlendirme.hekimReddetti")} · b@x.com · 26.12.2026 18:00`)).toBeTruthy();
  expect([screen.queryByText("bulanık") !== null, screen.queryByText(`garip · ${T("ai.gecmis.imzasiz")}`) !== null]).toEqual([true, true]);
  const p = props({ record: counted, earlier: "hataAg" });
  u.rerender(<AnalysisDetail {...p} />);
  expect(screen.getByText("neden:hataAg")).toBeTruthy();
  fireEvent.press(screen.getByTestId("ai-onceki-tekrar-7"));
  expect(p.onRetryEarlier).toHaveBeenCalledTimes(1);
});

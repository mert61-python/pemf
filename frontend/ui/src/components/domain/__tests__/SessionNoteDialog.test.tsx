// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 39) — seansın notu küçük pencerede yazılır: kaydedilemezse yazılan kaybolmaz; hekim değişince pencere kapanır (DA-35, K-d51).
 */
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => {
  const { View } = require("react-native");
  return { ModalEmergencyStop: () => <View testID="acil-durdur" /> };
});

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionNoteDialog } from "@/components/domain/SessionNoteDialog";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const onClose = jest.fn();
const onSaved = jest.fn();
const dialog = (session: object, identity = "a@x.com") => <SessionNoteDialog session={session} identity={identity} onClose={onClose} onSaved={onSaved} />;
const SESSION = { id: 7, patient_name: "Karabaş", session_date: "2026-12-26", start_time: "17:20:00", patient_notes: "Sakin." };
const box = () => screen.getByTestId("gecmis-not-kutu-7");
const save = () => act(async () => { fireEvent.press(screen.getByTestId("gecmis-not-kaydet")); });
beforeEach(() => { [mockPost, mockToast, onClose, onSaved].forEach((f) => f.mockReset()); });

it("KRİTİK: hangi seansın notu olduğu yazar, eski not kutuda; kaydedince liste yenilenir ve pencere kapanır", async () => {
  mockPost.mockResolvedValue({ status: "success" });
  render(dialog(SESSION));
  expect(screen.getByText("Karabaş · 26.12.2026 17:20")).toBeTruthy();
  expect(box().props.value).toBe("Sakin.");
  fireEvent.changeText(box(), "Uyudu.");
  await save();
  expect(mockPost).toHaveBeenCalledWith("/history/update_notes", { session_id: 7, notes: "Uyudu." }, { status: "error" }, { job: "note:7" });
  expect(mockToast).toHaveBeenCalledWith(T("seans.gecmis.notlarKaydedildi"), "success");
  expect([onSaved.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
});

it("KRİTİK: kaydedilemezse söylenir, pencere yazılanla açık kalır", async () => {
  mockPost.mockResolvedValue({ status: "error" });
  render(dialog({ ...SESSION, patient_notes: null }));
  expect(box().props.value).toBe("");
  fireEvent.changeText(box(), "Uyudu.");
  await save();
  expect(mockToast).toHaveBeenCalledWith(T("seans.gecmis.notlarKaydedilemedi"), "error");
  expect([onSaved.mock.calls.length, onClose.mock.calls.length, box().props.value]).toEqual([0, 0, "Uyudu."]);
});

it("Vazgeç kapatır, hiçbir şey göndermez; hekim değişince de kapanır (aynı hekimde kapanmaz)", () => {
  const u = render(dialog(SESSION));
  fireEvent.press(screen.getByTestId("gecmis-not-vazgec"));
  expect([onClose.mock.calls.length, mockPost.mock.calls.length]).toEqual([1, 0]);
  u.rerender(dialog(SESSION));
  expect(onClose).toHaveBeenCalledTimes(1);
  u.rerender(dialog(SESSION, "b@x.com"));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("KRİTİK (güvenlik, Y221): pencere seans sürerken de açık → kendi ACİL DURDUR'unu çizer", () => {
  render(dialog(SESSION));
  expect(screen.getByTestId("acil-durdur")).toBeTruthy();
});

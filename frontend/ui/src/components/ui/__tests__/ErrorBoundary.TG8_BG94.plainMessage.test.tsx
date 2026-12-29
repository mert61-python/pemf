// Author: mertaygn, cglrgrkn
/**
 * TG 8 + BG94 — ekran açılamayınca teknik İngilizce satır ortada durmaz.
 * TG 8: bilgisayardaki program kapalıyken tembel ekran parçası yüklenemez ("Loading module http://127.0.0.1…PatientScreen-….js failed") → neden ve
 * eylem söylenir; «Yeniden dene» parçayı GERÇEKTEN yeniden ister (`React.lazy` başarısız yüklemeyi sonsuza dek saklar → eski düğme hep aynı
 * hatayı gösteriyordu). Teknik satır yalnız "Ayrıntı" açılınca, maskeli.
 */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(() => Promise.resolve(null)) }));

import React, { Suspense } from "react";
import { Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { laterPress } from "./laterPress";
import { lazyScreen } from "@/utils/lazyScreen";

const RAW = "Loading module http://127.0.0.1:8000/_expo/static/js/web/PatientScreen-1a2b.js failed.\n(error: http://127.0.0.1:8000/x.js)";
beforeEach(() => { jest.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

it("KRİTİK: parça yüklenemeyince neden + 'Yeniden dene'; program dönünce aynı düğme ekranı AÇAR", async () => {
  let up = false;
  const load = jest.fn(async () => {
    if (!up) throw Object.assign(new Error(RAW), { name: "AsyncRequireError" });
    return { default: () => <Text>hasta listesi</Text> };
  });
  const Screen = lazyScreen(load);
  const u = render(<ErrorBoundary><Suspense fallback={<Text>bekle</Text>}><Screen /></Suspense></ErrorBoundary>);
  await settle();
  expect(u.getByText("Programla bağlantı koptu, yeniden deneyin.")).toBeTruthy();
  expect(u.queryByText(/Loading module|127\.0\.0\.1/)).toBeNull();
  expect(u.queryByText("Beklenmeyen bir hata oluştu")).toBeNull();
  fireEvent.press(u.getByText("Yeniden dene")); // program hâlâ kapalı
  await settle();
  expect(load).toHaveBeenCalledTimes(2);
  expect(u.getByText("Programla bağlantı koptu, yeniden deneyin.")).toBeTruthy();
  up = true;
  fireEvent.press(u.getByText("Yeniden dene"));
  await settle();
  expect(u.getByText("hasta listesi")).toBeTruthy();
});

it("KRİTİK (KVKK): Ayrıntı'da e-posta ve uzun numara maskeli", () => {
  const Broken = (): React.ReactElement => { throw new Error("kayıt okunamadı: ayse.kaya@ornek.com 05321234567"); };
  const u = render(<ErrorBoundary><Broken /></ErrorBoundary>);
  fireEvent.press(u.getByTestId("hata-ayrinti"));
  expect(u.getByText("kayıt okunamadı: [email] [num]")).toBeTruthy();
});

it.each([
  ["Loading module http://x/a.js failed.\n(error: http://x/a.js)", true], ['Requiring unknown module "2725".', true],
  ["Cannot read properties of null (reading 'kimlik')", false], ["Uploading module failed", false],
])("%s → bağlantı iletisi: %s; teknik satır yalnız Ayrıntı'da", (message, connection) => {
  const Broken = (): React.ReactElement => { throw new Error(message); };
  const u = render(<ErrorBoundary><Broken /></ErrorBoundary>);
  expect(u.queryByText("Programla bağlantı koptu, yeniden deneyin.") !== null).toBe(connection);
  expect(u.queryByText("Bu ekran gösterilemedi. Yeniden deneyin; sürerse uygulamayı kapatıp açın.") !== null).toBe(!connection);
  expect(u.queryByText(message)).toBeNull();
  const detail = u.getByTestId("hata-ayrinti");
  expect(detail.props.accessibilityState).toMatchObject({ expanded: false });
  fireEvent.press(detail);
  expect(u.getByText(message)).toBeTruthy();
  expect(u.getByTestId("hata-ayrinti").props.accessibilityState).toMatchObject({ expanded: true });
  laterPress();
  fireEvent.press(u.getByTestId("hata-ayrinti"));
  expect(u.queryByText(message)).toBeNull();
});

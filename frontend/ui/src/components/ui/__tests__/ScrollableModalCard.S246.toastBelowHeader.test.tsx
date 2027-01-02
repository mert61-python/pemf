// Author: mertaygn, cglrgrkn
/**
 * 2.4.6 (164-E süpürmesi) — telefonda bildirim ekrandayken açılan pencerenin başlığını ve X'ini örtüyordu: kendi başlığını (`header`) veren dört
 * pencere bildirime yerini söylemiyordu. Bildirim başlığın altında başlar; pencere kapanınca yeri de unutulur.
 * GERÇEK: ToastProvider, ScrollableModalCard ve dört pencere. Sahte: düğüm ölçüsü (`measureInWindow`), kabuk türü, ağ, canlı durum.
 */
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: () => new Promise(() => {}) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, wsConnected: true, donanimBelirsiz: false }),
}));
jest.mock("@/services/modules", () => ({ useModulSuruyor: () => false }));

import React, { useEffect } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { CabinService } from "@/components/domain/CabinService";
import { CabinSetupWizard } from "@/components/domain/CabinSetupWizard";
import { PatientPage } from "@/components/domain/PatientPage";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { toastAvoidTargets } from "@/components/ui/ownStops";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { platformConfirm } from "@/services/apiClient";

const HEADER = { top: 12, height: 56 };
const none = () => {};
let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
function Question() {
  useEffect(() => { void platformConfirm("Kayıt silinsin mi?", "Geri alınamaz."); }, []);
  return null;
}
const floats = (style: unknown) => (StyleSheet.flatten(style as object) as { position?: string } | undefined)?.position === "absolute";

const WINDOWS: [string, string, (open: boolean) => React.ReactNode][] = [
  ["Kabin servisi", "Kabin servisi", (open) => <CabinService visible={open} onKapat={none}><Text>gövde</Text></CabinService>],
  ["kurulum sihirbazı", "kabin-kurulum-adim-no", (open) => (
    <CabinSetupWizard visible={open} adimlar={[{ anahtar: "a", baslik: "Kamera", aciklama: "b" }]} onKapat={none} />
  )],
  ["hayvan formu", "Mia", (open) => (open ? (
    <PatientPage id="h1" ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }} onDuzenle={none} onSil={none} onClose={none} />
  ) : null)],
  ["onay sorusu", "onay-penceresi-baslik", (open) => (open ? <Question /> : null)],
  ["olağan başlık", "Olağan", (open) => <ScrollableModalCard visible={open} onRequestClose={none} title="Olağan"><Text>gövde</Text></ScrollableModalCard>],
];

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "web");
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: any) {
    if (floats(this.props.style)) cb(0, StyleSheet.flatten(this.props.style).top ?? 700, 390, 48);
    else cb(16, HEADER.top, 352, HEADER.height);
  });
});
afterEach(() => jest.restoreAllMocks());

it.each(WINDOWS)("bildirim dururken açılan pencerenin başlığı örtülmez: %s", async (_name, heading, window) => {
  const page = (open: boolean) => <ToastProvider><ApprovalDialogProvider><Reader />{window(open)}</ApprovalDialogProvider></ToastProvider>;
  const u = render(page(false));
  const top = () => {
    let n = u.getByText("Kamera 0 seçildi").parent;
    while (n && !floats(n.props.style)) n = n.parent;
    return StyleSheet.flatten(n?.props.style).top;
  };
  await act(async () => void show("Kamera 0 seçildi"));
  expect(top()).toBeUndefined(); // pencere yokken altta
  expect(toastAvoidTargets()).toHaveLength(0);

  await act(async () => u.rerender(page(true)));
  expect(u.queryByTestId(heading) ?? u.getByText(heading)).toBeTruthy();
  expect(toastAvoidTargets()).toHaveLength(1);
  expect(top()).toBe(HEADER.top + HEADER.height + STOP_BAR_GAP);

  const cancel = u.queryByTestId("onay-penceresi-vazgec");
  const later = Date.now() + 2000; // soru, açıldığı andaki basışı saymaz
  jest.spyOn(Date, "now").mockReturnValue(later);
  await act(async () => (cancel ? void fireEvent.press(cancel) : u.rerender(page(false))));
  expect(toastAvoidTargets()).toHaveLength(0);
});

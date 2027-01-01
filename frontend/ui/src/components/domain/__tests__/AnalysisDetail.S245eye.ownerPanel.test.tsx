// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz bulguları R1-28 ve R2-37: hayvan sahibinin analiz ayrıntısında "⋮" uzun başlıkta tek başına alt satıra düşüyordu; bilgisayarda dosya
 * KAYDEDEN düğme kâğıt uçak (gönder) simgesi taşıyordu. Simge, düğmenin adıyla aynı koşuldan gelir.
 */
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "pet_owner", isExpert: false, isResearcher: false }) }));

import React from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { render } from "@testing-library/react-native";
import { FileDown, Send } from "lucide-react-native";
import i18n from "i18next";
import { AnalysisDetail, type AnalysisDetailProps } from "@/components/domain/AnalysisDetail";
import { Panel } from "@/components/ui/Panel";

const props = {
  record: { id: 5, created_at: "2027-01-01T10:11:00", mode: "pet_owner", module_id: "disease", module_label: "Hastalık", patient_name: "Mia", operator_email: "a@x.com", input_type: "clinical", result_summary: "Üst Solunum Yolu Enfeksiyonu" },
  identity: "a@x.com", operator: "", menu: true, deleting: false, onDelete: jest.fn(), onShare: jest.fn(), saved: false, reviewing: false, onReview: jest.fn(),
  onDraft: jest.fn(), earlierErrorText: () => "", onRetryEarlier: jest.fn(),
} as unknown as AnalysisDetailProps;
const flat = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as never) as Record<string, unknown>;
afterEach(() => jest.restoreAllMocks());

it.each([["web", FileDown, Send, "ai.hayvanSahibi.veterinerRaporu"], ["android", Send, FileDown, "ai.hayvanSahibi.veterinereGonder"]] as const)(
  "KRİTİK (%s): rapor düğmesinin simgesi adıyla aynı işi söyler", (os, shown, hidden, label) => {
    jest.replaceProperty(Platform, "OS", os);
    const u = render(<AnalysisDetail {...props} inline />);
    expect([u.queryByText(i18n.t(label)) !== null, u.UNSAFE_queryAllByType(shown).length, u.UNSAFE_queryAllByType(hidden).length]).toEqual([true, 1, 0]);
  });

it("KRİTİK: uzun başlıkta ⋮ alt satıra inmez (başlık yerini içeriğinden değil kalan enden alır); düğmeler panelin altında görünür kalır", () => {
  const u = render(<AnalysisDetail {...props} inline={false} />);
  expect(flat(u.getAllByRole("header")[0])).toMatchObject({ flexBasis: 0, flexGrow: 1 });
  expect(u.getByTestId("ai-diger-5")).toBeTruthy();
});

it("KARŞIT: geniş eylemli panelde başlık eskisi gibi, sığmayan eylem alt satıra iner", () => {
  const u = render(<Panel title="Uzun başlık" action={<Text>eylem</Text>} />);
  expect(flat(u.getByRole("header")).flexBasis).toBeUndefined();
});

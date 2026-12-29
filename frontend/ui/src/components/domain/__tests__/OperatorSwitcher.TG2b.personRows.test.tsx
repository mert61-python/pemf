// Author: mertaygn, cglrgrkn
/** Hekim penceresi (tasarım s. 75): adı yazılmamış kişi e-postasıyla görünür, kilitli kişi listede belli olur; hesap penceresi olmayan yolu göstermez. */
let mockOperator: Record<string, unknown> = {};
let mockSession: { email: string } | null = null;
jest.mock("@/context/OperatorContext", () => ({ AUTO_LOCK_MS: 600000, useOperatorOptional: () => mockOperator }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));
jest.mock("@/hooks/useSurusteKapananPencere", () => ({ useSurusteKapananPencere: (open: boolean) => open }));

import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";

const open = (operators: object[], props: React.ComponentProps<typeof OperatorSwitcher> = {}) => {
  mockOperator = { operators, active: null, multiUser: operators.length > 0, lock: jest.fn(), refresh: jest.fn(), kimlikDbOkunamiyor: false };
  const u = render(<OperatorSwitcher {...props} />);
  fireEvent.press(u.getByTestId("operator-cipi"));
  return u;
};

it("KRİTİK: PIN'i kilitlenen kişinin satırında 'Kilitli' yazar; adı olmayan kişi e-postasıyla seçilir", () => {
  mockSession = { email: "dr.a@klinik.com" };
  const u = open([{ email: "dr.b@klinik.com", display_name: "Dr B", locked: true }, { email: "dr.c@klinik.com", display_name: "" }], { kip: "veterinarian" });
  expect(u.getAllByText("Kilitli")).toHaveLength(1);
  expect(u.getByLabelText("Seç: Dr B")).toBeTruthy();
  expect(u.getByLabelText("Seç: dr.c@klinik.com")).toBeTruthy();
});

it("hayvan sahibi: oturum e-postası bilinmiyorsa yarım cümle yazmaz; hesap menüsü bağlı değilse düğmesi de yok", () => {
  mockSession = null;
  const u = open([], { kip: "pet_owner" });
  expect(u.getByTestId("operator-aciklama").props.children).not.toMatch(/undefined|null|^\s/);
  expect(u.queryByLabelText("E-posta hesapları")).toBeNull();
  u.unmount();
  expect(open([], { kip: "pet_owner", onBaskaHesap: jest.fn() }).getByLabelText("E-posta hesapları")).toBeTruthy();
});

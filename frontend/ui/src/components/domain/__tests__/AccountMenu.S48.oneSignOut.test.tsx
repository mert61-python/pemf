// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #48 — tek hesap açıkken pencerede iki çıkış düğmesi vardı: satırda «Çıkış», altta «Çıkış yap». Tek hesapta yalnız alttaki kalır;
 * birden çok hesapta satırdaki O hesaptan, alttaki tümünden çıkar.
 */
let mockAccounts: string[];
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@klinik.com" }, hesaplar: mockAccounts, hesabaGec: jest.fn(), hesaptanCik: jest.fn(), hesapEkle: jest.fn() }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null }));
jest.mock("@/services/apiClient", () => ({ platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { auth: {} }, oturumDeposu: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));

import React from "react";
import { render } from "@testing-library/react-native";
import { AccountMenu } from "@/components/domain/AccountMenu";

const signOuts = (accounts: string[]) => {
  mockAccounts = accounts;
  const u = render(<AccountMenu visible onClose={jest.fn()} onTumundenCik={jest.fn()} />);
  return u.getAllByRole("button").map((b) => String(b.props.accessibilityLabel)).filter((name) => /çık/i.test(name));
};

it("KRİTİK: tek hesapta tek çıkış düğmesi", () => {
  expect(signOuts(["a@klinik.com"])).toEqual(["Çıkış yap"]);
});

it("KARŞIT: iki hesapta her satırın kendi çıkışı ve altta tümünden çıkış", () => {
  expect(signOuts(["a@klinik.com", "b@klinik.com"]).sort()).toEqual(["Tüm hesaplardan çık", "a@klinik.com hesabından çık", "b@klinik.com hesabından çık"].sort());
});

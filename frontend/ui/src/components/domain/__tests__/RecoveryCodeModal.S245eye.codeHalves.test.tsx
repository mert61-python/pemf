// Author: mertaygn, cglrgrkn
/** Göz R1-22: bant «yedek anahtarını saklayın» derken pencere yalnız «Kurtarma kodu» diyordu; kodun son grubu dar pencerede tek başına alta
 *  düşüyordu. Pencere iki adı birlikte söyler, kod 3 + 3 bölünür; hiçbir grup kaybolmaz. */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: jest.fn() }));
jest.mock("@/utils/recoveryPrint", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));

import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { RecoveryCodeModal } from "@/components/domain/RecoveryCodeModal";
import { kurtarmaKodunuYazdir } from "@/utils/recoveryPrint";
import { setActiveProfile } from "@/services/activeProfile";
import tr from "@/i18n/tr/band.json";
import settingsEn from "@/i18n/en/settings.json";
import settingsTr from "@/i18n/tr/settings.json";

const CODE = "ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2-34567";
const open = async (kod: string) => {
  mockGet.mockResolvedValue({ kod, usbSuruculeri: [] });
  render(<RecoveryCodeModal kip="goster" onKapat={jest.fn()} onDogrulandi={jest.fn()} />);
  await act(async () => {});
  expect(screen.getByText(kod)).toBeTruthy(); // kod tek yazıdır: tek seferde seçilir, kapanınca bütünüyle gider
  return within(screen.getByTestId("kurtarma-kodu")).UNSAFE_getAllByType(Text).map((n) => n.props).filter((p) => typeof p.children === "string");
};

it("KRİTİK: altı grup 3 + 3 iki parça, parçalar kendi içinde bölünmez; kod eksilmez", async () => {
  const parts = await open(CODE);
  expect(parts.map((p) => [p.children, (StyleSheet.flatten(p.style) as { whiteSpace?: string }).whiteSpace])).toEqual([["ABCDE-FGHJK-LMNPQ-", "nowrap"], ["RSTUV-WXYZ2-34567", "nowrap"]]);
  // Baskıya kodun tamamı, tek parça gider.
  await act(async () => { fireEvent.press(screen.getByText(tr.kurtarma.yazdir)); });
  expect(kurtarmaKodunuYazdir).toHaveBeenCalledWith(CODE, tr.kurtarma.pencereBaslik, tr.kurtarma.talimat);
});

it.each([["veterinarian", 1], ["researcher", 1], ["pet_owner", 0]] as const)("KRİTİK (PC 8, %s): kod ile parolalı yedeğin iki ayrı sır olduğu yazar; o yedeği olmayan hayvan sahibinde yazmaz", async (profile, n) => {
  const undo = setActiveProfile(profile);
  try {
    await open(CODE);
    expect(screen.queryAllByText(tr.kurtarma.parolaliYedek)).toHaveLength(n);
  } finally {
    undo();
  }
  // Öteki yer de bunu söyler.
  for (const [a, b] of [[settingsTr, /kurtarma kodu\) bu dosyayı açmaz/], [settingsEn, /recovery code\) does not open this file/]] as const) expect(a.veriTasima.parolaUyarisi).toMatch(b);
});

it("tiresiz kod olduğu gibi yazılır", async () => {
  expect((await open("ABCDE")).map((p) => p.children)).toEqual(["ABCDE"]);
});

it("pencere banttaki adı da söyler: «yedek anahtar» ve «kurtarma kodu»", async () => {
  await open(CODE);
  expect(screen.getByRole("header")).toHaveTextContent(tr.kurtarma.gosterBaslik);
  expect(tr.kurtarma.gosterBaslik).toMatch(/yedek anahtar.*kurtarma kodu/i);
});

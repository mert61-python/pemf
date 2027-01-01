/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** Göz R1-21: yedek parolasında kutunun içinde Edge'in kendi gözü, altında bizim «Parolayı göster»imiz vardı. `postexport-web.js` tarayıcının
 *  gözünü yalnız kutu SON ÇOCUK DEĞİLKEN gizler; düğmesi dışarıda olan kutular bunu `ownReveal` ile sağlar. Düğmesiz kutuda (PIN) göz kalır. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { BackupPassphraseDialog } from "@/components/domain/BackupPassphraseDialog";
import { ChangePasswordDialog } from "@/components/domain/ChangePasswordDialog";
import { TextField } from "@/components/ui/TextField";
import { Sahne } from "../../../context/__tests__/operatorRig";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(async () => { await s.sok(); });
/** Tarayıcının gözü gizlenen / çizilen şifre kutuları (kuralın kendi seçicisiyle). */
const eyes = () => ({
  hidden: document.querySelectorAll('input[type="password"]:not(:last-child)').length,
  drawn: document.querySelectorAll('input[type="password"]:last-child').length,
});

it.each([
  ["yedek parolası (gir)", <BackupPassphraseDialog key="a" visible kip="gir" onCancel={jest.fn()} onSubmit={jest.fn()} />, 1],
  ["yedek parolası (oluştur)", <BackupPassphraseDialog key="b" visible kip="olustur" onCancel={jest.fn()} onSubmit={jest.fn()} />, 2],
  ["şifre değiştirme", <ChangePasswordDialog key="c" email="a@b.co" onClose={jest.fn()} />, 3],
] as const)("KRİTİK: %s: tarayıcının ikinci gözü hiçbir kutuda yok", async (_name, el, n) => {
  await s.ciz(el);
  expect(eyes()).toEqual({ hidden: n, drawn: 0 });
});

it("düğmesiz şifre kutusunda tarayıcınınki kalır", async () => {
  await s.ciz(<TextField label="PIN" secureTextEntry />);
  expect(eyes()).toEqual({ hidden: 0, drawn: 1 });
});

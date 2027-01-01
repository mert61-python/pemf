// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz incelemesi: kayıtlı hekimi olan cihazda kimse seçili değilken açılan tanıtım «Hekim seçin» diyor, örnek hastayı göstermiyordu;
 * sonraki «hasta seçin» adımı boşa düşüyordu. Tanıtımda örnek kimlik vardır. Gerçek kimliği olanın adı değişmez, tanıtım kapanınca kimliksiz
 * hâl (Y103) döner.
 */
const mockGet = jest.fn();
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "sahip@klinik.com" } }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: jest.fn(async () => ({ ok: true, operator_token: "j" })), setOperatorToken: jest.fn() }));

import { act, render } from "@testing-library/react-native";

import { OperatorProvider, useOperator } from "@/context/OperatorContext";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { inScope } from "@/utils/patientScope";

let o!: ReturnType<typeof useOperator>;
const Yakala = () => { o = useOperator(); return null; };
const AYSE = { email: "ayse@klinik.com", display_name: "Ayşe" };
const kur = async (operators: unknown[]) => {
  mockGet.mockResolvedValue({ ok: true, data: operators });
  render(<OperatorProvider><Yakala /></OperatorProvider>);
  await act(async () => {});
};
const tur = (ac: boolean) => act(async () => void (ac ? tanitimDeposu.ac(null) : tanitimDeposu.kapat("kullanici")));
let seritBirak: () => void;
beforeEach(() => { seritBirak = tanitimDeposu.seridiBagla(); }); // tanıtım yalnız şeridi çizilirken açılır
afterEach(async () => { await tur(false); seritBirak(); });

it("KRİTİK: kimse seçili değilken tanıtımda örnek kimlik var, örnek (sahipsiz) hasta görünür; kapanınca yine kimliksiz", async () => {
  await kur([AYSE]);
  expect([o.operatorEmail, o.multiUser]).toEqual(["", true]);
  await tur(true);
  expect(tanitimDeposu.durum().acik).toBe(true);
  expect([o.multiUser, o.operators, o.kimlikDbOkunamiyor]).toEqual([false, [], false]);
  expect(inScope({ operator_email: null }, "mine", o.operatorEmail)).toBe(true);
  expect(inScope({ operator_email: AYSE.email }, "mine", o.operatorEmail)).toBe(false); // gerçek hekimin kaydı örnek kimliğin değildir
  await tur(false);
  expect([o.operatorEmail, o.multiUser, o.operators]).toEqual(["", true, [AYSE]]);
});

it("KARŞIT: hekim seçiliyken ve tek kullanıcılı cihazda tanıtım kimliği değiştirmez", async () => {
  await kur([AYSE]);
  await act(async () => void (await o.switchTo(AYSE.email, "123456")));
  await tur(true);
  expect([o.operatorEmail, o.active?.email, o.multiUser]).toEqual([AYSE.email, AYSE.email, true]);
  await tur(false);
  await kur([]);
  await tur(true);
  expect(o.operatorEmail).toBe("sahip@klinik.com");
});

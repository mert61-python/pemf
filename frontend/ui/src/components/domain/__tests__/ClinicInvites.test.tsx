// Author: mertaygn, cglrgrkn
/** "… sizi ekibine çağırdı" kartı: kilit kapalıyken istek yok, ayrılacağı klinik önceden yazar, kabul edince haklar yenilenir (2.4.5 · Y823). */
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { rpc: (n: string, a?: unknown) => mockServer().rpc(n, a) } }));
const mockServer = () => jest.requireActual("@/services/__tests__/teamServer").server;
let mockSnapshot: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnapshot, donanimBelirsiz: false }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ClinicInvites } from "@/components/domain/team/ClinicInvites";
import { give, rights, Rights } from "@/context/__tests__/accessRig";
import { NO_REPLY, ok, refused, server } from "@/services/__tests__/teamServer";
import { setToastHandler } from "@/services/toastBridge";

const IDLE = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const invite = (id: string, over: object = {}) => ({ id, clinic: "Mavi Klinik", role: "technician", leaves: null, ...over });
const serve = (...list: object[]) => { server.replies.my_invites = () => ok({ invites: list }); };
const toast = jest.fn();
beforeEach(() => { server.reset(); serve(invite("i1")); mockSnapshot = IDLE; toast.mockClear(); rights.refresh.mockClear(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));
const Screen = ({ visible = true }: { visible?: boolean }) => <Rights><ClinicInvites visible={visible} /></Rights>;
const settle = () => act(async () => {});
const draw = async () => { const u = render(<Screen />); await settle(); return u; };
type Ui = Awaited<ReturnType<typeof draw>>;
const rightsArrive = async (o: Parameters<typeof give>[0] = { clinic: null }) => { give(o); await settle(); };
const press = async (u: Ui, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const card = (u: Ui) => u.queryByTestId("klinik-cagrisi");

it("KRİTİK: kilit kapalıyken ne istek ne kart; hak bilgisi gelince sorulur, kilit kapanınca kart kalkar", async () => {
  const u = await draw();
  expect([!!card(u), server.calls]).toEqual([false, []]);
  await rightsArrive();
  expect(!!card(u)).toBe(true);
  expect(u.getByText("Mavi Klinik sizi ekibine çağırdı")).toBeTruthy();
  expect(u.getByText("Klinikteki rolünüz: Teknisyen")).toBeTruthy();
  expect(!!u.queryByTestId("klinik-cagrisi-ayrilis")).toBe(false);
  await rightsArrive({ clinic: null, as_of: "2027-03-01T09:00:00+00:00" });
  expect(server.calls).toHaveLength(2);
  await rightsArrive(null);
  expect(!!card(u)).toBe(false);
});

it("KRİTİK: kabul edince ayrılacağı klinik kartta yazar; kabul haklarını yeniler, sıradaki çağrı gelir", async () => {
  serve(invite("i1", { leaves: "Yeşil Klinik" }), invite("i2", { clinic: "Sarı Klinik" }));
  const u = await draw();
  await rightsArrive();
  expect(u.getByTestId("klinik-cagrisi-ayrilis").props.children).toBe("Kabul ederseniz Yeşil Klinik kliniğinden ayrılırsınız, modülleriniz yeni kliniğinkiler olur.");
  server.replies.invite_answer = () => { serve(invite("i2", { clinic: "Sarı Klinik" })); return ok({ changed: true }); };
  await press(u, "klinik-cagrisi-kabul");
  expect(server.writes()).toEqual([["invite_answer", { p_invite: "i1", p_accept: true }]]);
  expect(toast).toHaveBeenCalledWith("Mavi Klinik ekibine katıldınız.", "success");
  expect(rights.refresh).toHaveBeenCalledTimes(1);
  expect(u.getByText("Sarı Klinik sizi ekibine çağırdı")).toBeTruthy();
});

it("ret: çağrı kalkar, haklar yenilenmez", async () => {
  const u = await draw();
  await rightsArrive();
  server.replies.invite_answer = () => { serve(); return ok(); };
  await press(u, "klinik-cagrisi-reddet");
  expect(server.writes()).toEqual([["invite_answer", { p_invite: "i1", p_accept: false }]]);
  expect([!!card(u), rights.refresh.mock.calls.length, toast.mock.calls]).toEqual([false, 0, [["Çağrı reddedildi.", "success"]]]);
});

it.each(["invite_expired", "not_found"])("geçerliliği kalmamış çağrı (%s): nedeni söylenir, liste yenilenir; internet yoksa kart durur", async (code) => {
  const u = await draw();
  await rightsArrive();
  server.replies.invite_answer = () => NO_REPLY;
  await press(u, "klinik-cagrisi-kabul");
  expect(toast).toHaveBeenLastCalledWith("İnternete ulaşılamadı. Bağlantıyı denetleyip yeniden deneyin.", "error");
  expect([card(u) !== null, server.calls.filter(([n]) => n === "my_invites").length]).toEqual([true, 1]);
  server.replies.invite_answer = () => { serve(); return refused(code); };
  await press(u, "klinik-cagrisi-reddet");
  expect(toast).toHaveBeenLastCalledWith("Bu çağrı artık geçerli değil. Klinik yöneticisinden yeniden çağırmasını isteyin.", "error");
  expect(!!card(u)).toBe(false);
});

it("yanıt beklenirken iki düğme de kapalıdır", async () => {
  const u = await draw();
  await rightsArrive();
  server.replies.invite_answer = () => new Promise(() => undefined) as never;
  await press(u, "klinik-cagrisi-kabul");
  expect(["kabul", "reddet"].map((x) => u.getByTestId(`klinik-cagrisi-${x}`).props.accessibilityState)).toEqual([expect.objectContaining({ busy: true, disabled: true }), expect.objectContaining({ disabled: true })]);
});

it("KRİTİK: cihaz çalışırken ve başka ekrandayken kart çizilmez; dönünce yeniden sorulmadan gelir", async () => {
  const u = await draw();
  await rightsArrive();
  mockSnapshot = { ...IDLE, coils: [{ id: 1, running: true }] };
  u.rerender(<Screen />);
  expect(!!card(u)).toBe(false);
  mockSnapshot = IDLE;
  u.rerender(<Screen visible={false} />);
  expect(!!card(u)).toBe(false);
  u.rerender(<Screen />);
  expect([card(u) !== null, server.calls.length]).toEqual([true, 1]);
});

it("SIRA: kilit kapandıktan sonra gelen liste kartı geri getirmez", async () => {
  let late: (r: unknown) => void = () => undefined;
  server.replies.my_invites = () => new Promise((r) => { late = r as never; }) as never;
  const u = await draw();
  await rightsArrive();
  await rightsArrive(null);
  await act(async () => { late(ok({ invites: [invite("i1")] })); });
  expect(!!card(u)).toBe(false);
});

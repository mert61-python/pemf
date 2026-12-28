// Author: mertaygn, cglrgrkn
/** BG96 — kablo çekilince / cihaz kilitlenince "seans sürüyor" doğrulanmış sayılmaz. */
import { sessionUnverified } from "@/utils/sessionFreshness";

const s = (o: object) => o as Parameters<typeof sessionUnverified>[0];
it.each([
  ["kart bağlı, kilit yok", { stm: "online" }, true, false],
  ["kart bağlı, kilit açık", { stm: "online", estopMandali: { aktif: false } }, true, false],
  ["kablo çekildi", { stm: "offline" }, true, true],
  ["cihaz kilitli", { stm: "online", estopMandali: { aktif: true } }, true, true],
  ["canlı durum hiç gelmedi (başlangıç değeri 'offline')", { stm: "offline" }, false, false],
  ["bağlam alanı vermiyor", { stm: "offline" }, undefined, true],
  ["kart durumu bildirilmedi", {}, true, false],
])("%s", (_ad, snap, veri, beklenen) => {
  expect(sessionUnverified(s(snap), veri as boolean | undefined)).toBe(beklenen);
});

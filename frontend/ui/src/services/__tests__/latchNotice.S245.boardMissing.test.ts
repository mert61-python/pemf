// Author: mertaygn, cglrgrkn
/** 2.4.5 YE-3 — kart takılı değilken «Toplu Başlat» ve AI Pro'nun başlatması parlaktı; basınca «Hasta seçilmedi» deyip asıl engeli gizliyordu. */
import { boardMissingReason } from "@/services/latchNotice";
import type { ConnectionState } from "@/types/domain";

const reason = (stm: ConnectionState, over: { espEtkin?: boolean; wsConnected?: boolean; haveRealData?: boolean } = {}) =>
  boardMissingReason({ stm, espEtkin: over.espEtkin }, { wsConnected: over.wsConnected ?? true, haveRealData: over.haveRealData ?? true });

it("KRİTİK: kart yoksa neden yazar; kart varken, veri gelmeden, bağlantı yokken ve ESP'li kurulumda başlatma bununla kapanmaz", () => {
  const text = "Cihaz bulunamadı. USB kablosunu ve gücünü kontrol edin.";
  expect([reason("offline"), reason("devre_disi"), reason("warning")]).toEqual([text, text, text]); // kablo çıkınca sunucu "warning" yollar
  expect([reason("online"), reason("error"), reason("offline", { haveRealData: false }), reason("offline", { wsConnected: false }), reason("offline", { espEtkin: true })])
    .toEqual([null, null, null, null, null]);
  expect(boardMissingReason(null, { wsConnected: true })).toBeNull();
});

// Author: mertaygn, cglrgrkn
/**
 * DA-51 (INC-A-80) — bilgisayardaki uygulama boştayken kapatılınca telefondaki tanıtım kartı "ACİL DURDUR kilidi açılınca açılır" diyordu:
 * açılacak bir kilit yok, yalnız bilgisayardaki uygulama kapalı. Gerçek kilitte (kullanıcının bastığı ACİL DURDUR) eski metin kalır.
 */
import i18n from "i18next";

import { engelMetni } from "@/ogretici/engelMetni";
import { tanitimEngeli } from "@/ogretici/tanitimKarti";

const NONE = { belirsiz: false, modulSuruyor: false, yerelTeyitsiz: false };
const latch = (over: object) => ({ estopMandali: { aktif: true, neden: "uygulama_kapanisi", nesil: 2, oncekiOturum: false, ...over } }) as never;

it("KRİTİK: bilgisayardaki uygulama kapandıysa 'kilit' denmez, uygulamanın açılması söylenir", () => {
  const reason = tanitimEngeli(latch({ bostaKapanis: true }), NONE);
  expect(reason).toBe("pcClosed");
  expect(engelMetni(i18n.t, reason!)).toBe("Bilgisayardaki uygulama açılınca başlatılabilir");
});

it.each([["bobin sürerken kapandı", { bostaKapanis: false }], ["eski sunucu (alan yok)", {}], ["ACİL DURDUR'a basıldı", { neden: "manual" }]])("KARŞIT: %s → kilit metni kalır", (_name, over) => {
  const reason = tanitimEngeli(latch(over), NONE);
  expect(engelMetni(i18n.t, reason!)).toBe("ACİL DURDUR kilidi açılınca açılır");
});

it("kilit yoksa engel yok; kapanış bilgisi tek başına engel değildir", () => {
  expect(tanitimEngeli({ estopMandali: { aktif: false, bostaKapanis: true } } as never, NONE)).toBeNull();
});

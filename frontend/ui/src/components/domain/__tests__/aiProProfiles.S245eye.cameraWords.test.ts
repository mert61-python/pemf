// Author: mertaygn, cglrgrkn
/** 2.4.5 göz T3-2: sabit kabin kamerasında «kamerayı hastaya doğrultun» hekimi kamerayı oynatıp kalibrasyonu bozmaya yönlendiriyordu. */
import i18n from "@/i18n";
import { aramaSozu } from "@/components/domain/aiProProfiles";

it.each(["tr", "en"])("KRİTİK (%s): kabinde hasta yer değiştirir, kameradan söz edilmez; telefonda kamera doğrultulur", (lng) => {
  const t = i18n.getFixedT(lng);
  for (const m of Object.values(aramaSozu(t, true))) expect(m).not.toMatch(/kamera|camera/i);
  for (const m of Object.values(aramaSozu(t, false))) expect(m).toMatch(/kamera|camera/i);
});

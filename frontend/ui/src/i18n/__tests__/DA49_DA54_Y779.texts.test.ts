// Author: mertaygn, cglrgrkn
/**
 * Three sentences that promised something the screen does not have:
 *  DA-49 "refresh History › Sessions" — there is no refresh button; the list is read again when the tab is opened.
 *  DA-54 the clinic's AI assessment screen said "autonomous pain analysis and session" — the screen starts no session.
 *  Y779 (1) the login footer said "authorised operators only" to every pet owner.
 */
import enAyarlar from "@/i18n/en/settings.json";
import enGiris from "@/i18n/en/login.json";
import enKabuk from "@/i18n/en/shell.json";
import trAyarlar from "@/i18n/tr/settings.json";
import trGiris from "@/i18n/tr/login.json";
import trKabuk from "@/i18n/tr/shell.json";

it("DA-49: restore messages say what can really be done — open the tab again", () => {
  for (const key of ["iceAgHatasi", "iceZamanAsimi"] as const) {
    expect(trAyarlar.veriTasima[key]).toMatch(/Geçmiş › Seanslar'ı yeniden açın\.$/);
    expect(enAyarlar.veriTasima[key]).toMatch(/open History › Sessions again/);
    expect(enAyarlar.veriTasima[key]).not.toMatch(/refresh/i);
  }
});

it("DA-54: the assessment screen's name (menu and title; it has no subtitle any more) promises no session and no autonomous analysis", () => {
  expect(trKabuk).not.toHaveProperty("sayfa");
  expect(`${trKabuk.menu.yapayZeka} ${trKabuk.menu.kedim} ${trKabuk.menu.analizler}`).not.toMatch(/seans|otonom/i);
  expect(`${enKabuk.menu.yapayZeka} ${enKabuk.menu.kedim} ${enKabuk.menu.analizler}`).not.toMatch(/session|autonomous/i);
});

it("Y779 (1): the login footer fits a pet owner too", () => {
  expect(trGiris.altBilgi).toBe("PEMF Vet · Hesabınızı başkasıyla paylaşmayın.");
  expect(enGiris.altBilgi).toBe("PEMF Vet · Do not share your account with anyone.");
});

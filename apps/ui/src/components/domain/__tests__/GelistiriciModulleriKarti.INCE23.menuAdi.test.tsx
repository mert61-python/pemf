// Author: mertaygn, cglrgrkn
/**
 * INC-E-23 (Y644, R4 ARTIMLI `R4a-5.md` R4a5-MET-2 → E:G5b-5) — "Geliştirici modülleri" açıklaması kullanıcıya yolu tarif ediyor
 * ("Açıkken Kontrol sekmesinde …"), ama A:G5b-1a menüde "Kontrol"ü veterinerde "Seans", araştırmada "Deney (AI Pro)" yaptı → menüde
 * bulunmayan bir sekme adı. Kart profilden bağımsız çizildiği için metin iki adı birlikte söyler (Y644: "Seans (araştırmada Deney)
 * ekranında"); EN "Session (Experiment in research)" (terim sözlüğü: Seans → Session, Deney → Experiment). Öteki iki cümle AYNEN.
 */
const mockApi = { listele: jest.fn(), gorunurlukYaz: jest.fn() };
jest.mock("@/services/moduller", () => ({
  get modulApi() {
    return mockApi;
  },
}));

import React from "react";
import i18n from "i18next";
import { act, render } from "@testing-library/react-native";
import { GelistiriciModulleriKarti } from "@/components/domain/GelistiriciModulleriKarti";
import { __bayrakTestiAyarla } from "@/i18n/dil";

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

async function aciklama(): Promise<string> {
  mockApi.listele.mockResolvedValue({ tamam: true, veri: { gorunur: false } });
  const u = render(<GelistiriciModulleriKarti />);
  await act(async () => { await Promise.resolve(); });
  type Dugum = { props: { children?: unknown } };
  const metinler = u.root.findAll((n: Dugum) => typeof n.props.children === "string" && /modül|module/i.test(n.props.children));
  const m = metinler.map((n: Dugum) => String(n.props.children)).find((x: string) => x.length > 60) ?? "";
  u.unmount();
  return m;
}

it("KRİTİK INC-E-23: TR açıklama menüdeki adı söyler — 'Seans (araştırmada Deney) ekranında'; 'Kontrol sekmesi' YOK", async () => {
  const m = await aciklama();
  expect(m).toBe(
    "Açıkken Seans (araştırmada Deney) ekranında geliştiricilerin kontrol modülleri seçilebilir. Satılan üründe kapalı kalmalıdır. " +
      "ACİL DURDUR her durumda çalışan modülleri de durdurur.",
  );
  expect(m).not.toMatch(/Kontrol sekmesi/);
});

it("KRİTİK INC-E-23: EN açıklama 'Session screen (Experiment in research)'; 'Control tab' YOK", async () => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage("en");
  const m = await aciklama();
  expect(m).toBe(
    "When on, developers' control modules can be selected on the Session screen (Experiment in research). Keep this off in the product " +
      "as sold. EMERGENCY STOP always stops running modules too.",
  );
  expect(m).not.toMatch(/Control tab/);
});

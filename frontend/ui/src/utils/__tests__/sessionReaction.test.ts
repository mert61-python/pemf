// Author: mertaygn, cglrgrkn
/** Seans sonunda seçilen hasta tepkisi kayda Türkçe yazılır; İngilizce arayüzde seans notu «Sakinleşti» diye okunuyordu. */
import { dilSec } from "@/i18n";
import i18n from "i18next";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { noteText } from "@/utils/removedValue";
import { REACTIONS, reactionLabel, toggleReaction, translateReactions } from "@/utils/sessionReaction";

const store = { setItem: async () => undefined };
const speak = async (lang: "tr" | "en") => { __bayrakTestiAyarla(lang === "en"); await dilSec(lang, store); };
afterEach(() => speak("tr").then(() => __bayrakTestiAyarla(null)));
const read = (note: string) => noteText(i18n.t, note);

it("KRİTİK: İngilizcede tepki İngilizce okunur; serbest yazı (içinde ayraç geçse de) aynen kalır", async () => {
  await speak("en");
  expect(read("Sakinleşti")).toBe("Calmed");
  expect(read(" Sakinleşti, Uyudu — Tepki yok — sağ bacak ")).toBe("Calmed, Slept — Tepki yok — sağ bacak");
  expect(REACTIONS.map((x) => reactionLabel(i18n.t, x))).toEqual(["Calmed", "Moved around", "Slept", "Anxious", "No reaction", "Discomfort"]);
});

it("KRİTİK: «Tepki yok» ötekilerle birlikte kalmaz (göz bulgusu R1-39); öteki tepkiler birlikte seçilebilir, ikinci basış bırakır", () => {
  const press = (...pressed: (typeof REACTIONS)[number][]) => [...pressed.reduce<Set<string>>((s, r) => toggleReaction(s, r), new Set())];
  expect(press("Hareket etti", "Sakinleşti", "Tepki yok")).toEqual(["Tepki yok"]);
  expect(press("Tepki yok", "Hareket etti")).toEqual(["Hareket etti"]);
  expect(press("Endişeli", "Sakinleşti")).toEqual(["Endişeli", "Sakinleşti"]);
  expect(press("Tepki yok", "Tepki yok")).toEqual([]);
});

it("KARŞIT: tepki listesinde olmayan söz taşıyan not hiç değiştirilmez; Türkçede not aynen", async () => {
  await speak("en");
  expect(["Uyudu, iştahı yerinde — not", "Uyudu gibi", "", "Boncuk — Uyudu"].map(read)).toEqual(["Uyudu, iştahı yerinde — not", "Uyudu gibi", "", "Boncuk — Uyudu"]);
  await speak("tr");
  const all = `${REACTIONS.join(", ")} — not`;
  expect(translateReactions(i18n.t, all)).toBe(all);
});

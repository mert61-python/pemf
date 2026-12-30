// Author: mertaygn, cglrgrkn
import i18n from "i18next";
import { ageText, weightText } from "@/utils/ageWeightText";

afterEach(() => i18n.changeLanguage("tr"));

describe("hasta şeridindeki yaş ve kilo", () => {
  it("kilo birimiyle, ondalık yazımı dile göre", async () => {
    expect(weightText("5.1")).toBe("5,1 kg");
    expect(weightText("5,1")).toBe("5,1 kg");
    await i18n.changeLanguage("en");
    expect(weightText("5.1")).toBe("5.1 kg");
  });

  it("62 (Y806): bir yaşından küçük ay, büyük «yaş» olarak («yıl» değil)", () => {
    expect(ageText("9")).toBe("9 yaş");
    expect(ageText("2.5")).toBe("2,5 yaş");
    expect(ageText("0.33")).toBe("4 ay");
    expect(ageText("0.01")).toBe("1 ay");
    expect(ageText("0")).toBe("0 yaş");
  });

  it("okunamayan eski kayıt aynen, boş alan boş", () => {
    expect(ageText("yavru")).toBe("yavru");
    expect(ageText("-3")).toBe("-3");
    expect(weightText("hafif")).toBe("hafif kg");
    expect(ageText(undefined)).toBe("");
    expect(weightText("")).toBe("");
  });
});

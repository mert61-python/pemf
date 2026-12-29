// Author: mertaygn, cglrgrkn
/** Araştırma Ana Ekranı'nın listeleri (tasarım s. 78): örneği, kipi ya da modülü yazılmamış eski kayıt satırı boş ya da "undefined" görünmez. */
import React from "react";
import { render, within } from "@testing-library/react-native";
import { wideWindow } from "@/screens/__tests__/controlScreenKit";
import { SonAnalizlerKarti, SonDeneylerKarti } from "@/components/domain/AnaEkranKartlari";

let size: jest.SpyInstance;
beforeEach(() => { size = wideWindow(); });
afterEach(() => size.mockRestore());

const rowTexts = (u: ReturnType<typeof render>, id: string) => within(u.getByTestId(id)).getAllByText(/./).map((x) => x.props.children as string);
const list = <T,>(liste: T[]) => ({ tur: "tamam" as const, liste, hamBos: false });

it("deneyin örneği ve kipi yazılmamışsa adı 'örnek seçilmedi', kipi '—'", () => {
  const u = render(<SonDeneylerKarti kimlikIstemi="" onTumu={jest.fn()} durum={list([{ id: 1 }, { id: 2, patient_name: "Petri 24-1", treatment_mode: "Manuel" }])} />);
  expect(rowTexts(u, "ana-son-deney-0").slice(0, 2)).toEqual(["örnek seçilmedi", "—"]);
  expect(rowTexts(u, "ana-son-deney-1").slice(0, 2)).toEqual(["Petri 24-1", "Manuel"]);
  expect(JSON.stringify(u.toJSON())).not.toContain("undefined");
});

it("analizin modülü yazılmamışsa satırın adı örnektir ve altında yinelenmez; modülü belliyse örnek altta yazar", () => {
  const u = render(<SonAnalizlerKarti kimlikIstemi="" onTumu={jest.fn()}
    durum={list([{ id: 1, patient_name: "Petri 24-1", created_at: "2026-12-26T10:00:00" }, { id: 2, patient_name: "Petri 24-2", module_label: "Kanser", created_at: "2026-12-26T10:00:00" }])} />);
  expect(rowTexts(u, "ana-son-analiz-0").filter((x) => x === "Petri 24-1")).toHaveLength(1);
  expect(rowTexts(u, "ana-son-analiz-0")[0]).toBe("Petri 24-1");
  expect(rowTexts(u, "ana-son-analiz-1").slice(0, 2)).toEqual(["Kanser", "Petri 24-2"]);
});

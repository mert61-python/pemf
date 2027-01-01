// Author: mertaygn, cglrgrkn
/** Toplu silmede neyin silineceği basmadan önce görünür: geniş ekranda sağdaki sütun seçilenleri adlarıyla yazar (tasarım s. 15). */
import React from "react";
import { Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

let mockWidth = 1000;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ ...jest.requireActual("@/hooks/useResponsive").useResponsive(), contentWidth: mockWidth }) }));

import { SelectBar, SelectionPanel } from "@/components/ui/SelectBar";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const onSil = jest.fn();
beforeEach(() => { onSil.mockClear(); mockWidth = 1000; });

it("KRİTİK: seçilenler adları ve alt bilgileriyle listelenir; sayı silme düğmesinde, onayın sorulacağı altında", () => {
  const u = render(<SelectionPanel seciliSayi={2} onSil={onSil} silEtiketi="Seçili Hastaları Sil" testID="s"
    items={[{ key: "a", title: "Mia", subtitle: "Kedi · Ayşe" }, { key: "b", title: "Pamuk" }]} />);
  for (const text of [T("kabuk.secim.secilenler"), "Mia", "Kedi · Ayşe", "Pamuk", "Seçili Hastaları Sil (2)", T("kabuk.secim.onayNotu")]) expect([text, u.queryByText(text) !== null]).toEqual([text, true]);
  fireEvent.press(u.getByTestId("s-sil"));
  expect(onSil).toHaveBeenCalledTimes(1);
});

it("seçim boşken: ne yapılacağı yazar, silme düğmesi kapalı", () => {
  const u = render(<SelectionPanel seciliSayi={0} onSil={onSil} items={[]} />);
  expect(u.queryByText(T("kabuk.secim.silmekIcinSecin"))).not.toBeNull();
  fireEvent.press(u.getByTestId("secim-cubugu-sil"));
  expect(onSil).not.toHaveBeenCalled();
  expect(u.queryByText(T("kabuk.secim.seciliSil"))).not.toBeNull();
});

describe("şerit", () => {
  const bar = (p: Partial<React.ComponentProps<typeof SelectBar>> = {}) => {
    const calls = { onTumunuSec: jest.fn(), onTemizle: jest.fn(), onVazgec: jest.fn() };
    const u = render(<SelectBar testID="s" seciliSayi={1} hepsiSecili={false} onSil={onSil} {...calls} {...p}><Text>Dışa aktar</Text></SelectBar>);
    return { u, ...calls };
  };
  it("KRİTİK: silme düğmesi panelde ise şeritte İKİNCİSİ çizilmez; ekranın kendi işi yine durur", () => {
    const { u } = bar({ silPanelde: true });
    expect(u.queryByTestId("s-sil")).toBeNull();
    expect(u.queryByText("Dışa aktar")).not.toBeNull();
  });
  it("bir kısmı seçiliyken hem 'Tümünü Seç' hem 'Seçimi Temizle'; hepsi seçiliyken yalnız 'Seçimi Temizle'; boşken yalnız 'Tümünü Seç'", () => {
    const a = bar();
    fireEvent.press(a.u.getByTestId("s-tumunu"));
    fireEvent.press(a.u.getByTestId("s-temizle"));
    fireEvent.press(a.u.getByTestId("s-vazgec"));
    expect([a.onTumunuSec, a.onTemizle, a.onVazgec].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    const b = bar({ hepsiSecili: true });
    expect(b.u.queryByTestId("s-temizle")).toBeNull();
    fireEvent.press(b.u.getByText(T("kabuk.secim.secimiTemizle")));
    expect([b.onTumunuSec.mock.calls.length, b.onTemizle.mock.calls.length]).toEqual([0, 1]);
    const c = bar({ seciliSayi: 0 });
    expect(c.u.queryByTestId("s-temizle")).toBeNull();
    expect(c.u.queryByText(T("kabuk.secim.tumunuSec"))).not.toBeNull();
  });
  it("KRİTİK (2.4.5 göz R2-23): seçilenlerle silmekten başka iş de yapılıyorsa başlık yalnız 'silmek için' demez", () => {
    expect(bar({ seciliSayi: 0 }).u.queryByText(T("kabuk.secim.kayitSecin"))).not.toBeNull();
    const only = render(<SelectBar testID="t" seciliSayi={0} hepsiSecili={false} onSil={onSil} onTumunuSec={jest.fn()} onTemizle={jest.fn()} onVazgec={jest.fn()} />);
    expect(only.queryByText(T("kabuk.secim.silmekIcinSecin"))).not.toBeNull();
  });
  it("telefon: kapatma sayacın yanında X (adı okunur); 'Seçimi Temizle' ayrıca yer kaplamaz", () => {
    mockWidth = 340;
    const { u, onVazgec } = bar();
    expect(u.queryByTestId("s-temizle")).toBeNull();
    expect(u.queryByText(T("hasta.liste.secimiKapat"))).toBeNull();
    fireEvent.press(u.getByLabelText(T("hasta.liste.secimiKapat")));
    expect(onVazgec).toHaveBeenCalledTimes(1);
    expect(u.getByTestId("s-vazgec")).toBeTruthy();
  });
});

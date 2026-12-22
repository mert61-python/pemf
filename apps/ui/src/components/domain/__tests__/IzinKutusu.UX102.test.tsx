// Author: mertaygn, cglrgrkn
/** UX-102 / TEL-2: izin kutusu bileşeni — tür metinleri, web'de ayar düğmesi yok (tarayıcı ipucu), openSettings hatası yutulur. */
import React from "react";
import { Linking, Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { IzinKutusu, IzinNedeni } from "@/components/domain/IzinKutusu";

afterEach(() => jest.restoreAllMocks());

describe("IzinKutusu", () => {
  it("tür yoksa hiçbir şey çizmez", () => {
    const u = render(<IzinKutusu tur={null} onKapat={jest.fn()} />);
    expect(u.queryByTestId("izin-kutusu")).toBeNull();
  });

  it("kamera: metin + ayarlar; openSettings reddederse ÇÖKMEZ", async () => {
    const ayar = jest.spyOn(Linking, "openSettings").mockRejectedValue(new Error("yok"));
    const kapat = jest.fn();
    const u = render(<IzinKutusu tur="kamera" onKapat={kapat} />);
    expect(u.queryByText(/^Kamera izni verilmedi/)).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Telefon ayarlarını aç")); });
    expect(ayar).toHaveBeenCalled();
    fireEvent.press(u.getByText("Kapat"));
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it("web: ayar düğmesi YOK, tarayıcı kilit simgesi ipucu VAR", () => {
    jest.replaceProperty(Platform, "OS", "web");
    const u = render(<IzinKutusu tur="mikrofon" onKapat={jest.fn()} />);
    expect(u.queryByText("Telefon ayarlarını aç")).toBeNull();
    expect(u.queryByText(/adres çubuğundaki kilit simgesinden/)).not.toBeNull();
    expect(u.queryByText(/^Mikrofon izni verilmedi/)).not.toBeNull();
  });

  it("neden satırları iki tür için", () => {
    expect(render(<IzinNedeni tur="mikrofon" />).queryByText(/mikrofon izni istenir/)).not.toBeNull();
    expect(render(<IzinNedeni tur="kamera" />).queryByText(/kamera izni istenir/)).not.toBeNull();
  });
});

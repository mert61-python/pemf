/**
 * KP-3 C · UpdateBanner kapsanmayan kolları — her test bir DAVRANIŞ iddiası:
 *  - UpdateBanner: yeni APK varsa bant görünür ve dokununca APK adresi açılır (açma düşse de çökmez); donanım ÇALIŞIRKEN bant
 *    çizilmez (seans ortasında güncelleme teklif edilmez); adres yoksa dokunuş hiçbir şey açmaz.
 * SAHTE: güncelleme denetimi (ağ sınırı), donanım-çalışıyor kancası, Linking (platform).
 */
const mockGuncelleme = jest.fn();
let mockCalisiyor = false;
jest.mock("@/services/updates", () => ({ checkMobileUpdate: (...a: unknown[]) => mockGuncelleme(...a) }));
jest.mock("@/hooks/useDonanimCalisiyor", () => ({ useDonanimCalisiyor: () => mockCalisiyor }));

import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { UpdateBanner } from "@/components/ui/UpdateBanner";

afterEach(() => { jest.restoreAllMocks(); mockCalisiyor = false; });

describe("UpdateBanner", () => {
  it("yeni APK varsa dokununca adres açılır (açma düşse de çökmez)", async () => {
    mockGuncelleme.mockResolvedValue({ available: true, apkUrl: "https://indir.example/pemf-2.3.36.apk", version: "2.3.36" });
    const ac = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("tarayıcı yok"));
    const u = render(<UpdateBanner />);
    await act(async () => {});
    await act(async () => { fireEvent.press(u.getByRole("button")); });
    expect(ac).toHaveBeenCalledWith("https://indir.example/pemf-2.3.36.apk");
  });

  it("donanım çalışırken bant çizilmez; adres yoksa dokunuş hiçbir şey açmaz", async () => {
    mockGuncelleme.mockResolvedValue({ available: true, apkUrl: "https://indir.example/x.apk" });
    mockCalisiyor = true;
    let u = render(<UpdateBanner />);
    await act(async () => {});
    expect(u.queryByRole("button")).toBeNull();
    u.unmount();
    mockCalisiyor = false;
    mockGuncelleme.mockResolvedValue({ available: true });
    const ac = jest.spyOn(Linking, "openURL");
    ac.mockClear(); // ⚠️ spyOn önceki testin casusunu döndürebilir — çağrılar birikmesin
    u = render(<UpdateBanner />);
    await act(async () => {});
    await act(async () => { fireEvent.press(u.getByRole("button")); });
    expect(ac).not.toHaveBeenCalled();
  });
});

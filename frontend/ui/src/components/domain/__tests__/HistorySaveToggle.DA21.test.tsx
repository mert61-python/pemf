// Author: mertaygn, cglrgrkn
/**
 * DA-21 (UX-069 kalanı, K-b44) — sonuç kartında "Geçmişe kaydet ✓" (varsayılan açık).
 *
 * SÖZLEŞME: kayıt analiz bitince KENDİLİĞİNDEN yazılır (işaret açık gelir, ek dokunuş yok) · işaret kaldırılınca O kayıt sunucudan silinir
 * (kendi e-postasıyla), yeniden konunca aynı kayıt yeniden yazılır · sunucu silmeyi reddederse işaret YERİNDE kalır · kaydı olmayan ya da
 * yazılamayan sonuçta satır YOK · kayıt sonuçtan SONRA biter (geç gelen veri): kimlik gelmeden kaldırılan işaret kimliği BEKLER ·
 * ekrandan çıkıp dönünce aynı sonuç aynı işareti gösterir.
 * GERÇEK: bileşen, `analysisRecord` bağı, katalog. SAHTE: `apiPost` (ağ sınırı), oturum / kişi bağlamı.
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";

const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));
let mockOturum: { email?: string } | null = null;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockOturum }) }));
let mockKisi: { operatorEmail: string } | null = null;
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockKisi }));

import { HistorySaveToggle } from "@/components/domain/HistorySaveToggle";
import { kaydiBagla, kayitBagi, type KayitKimligi } from "@/services/analysisRecord";

const ETIKET = "Geçmişe kaydet";
const YOK = "Bu sonuç geçmişte yok. Kaydetmek için kutuya dokunun.";
const kutu = () => screen.getByRole("checkbox", { name: ETIKET });
const isaretli = () => kutu().props.accessibilityState.checked;
const bas = async () => { await act(async () => { fireEvent.press(kutu()); }); };
const ciz = async (el: React.ReactElement) => { const r = render(el); await act(async () => undefined); return r; };

beforeEach(() => {
  mockPost.mockReset().mockResolvedValue({ status: "success" });
  mockOturum = { email: "Sahip@Ev.com" };
  mockKisi = { operatorEmail: "Dr@Klinik.com" };
});
afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

describe("DA-21 · Geçmişe kaydet", () => {
  it("KRİTİK: işaret AÇIK gelir, hiçbir şeye dokunmadan kayıt bir kez yazılmıştır; silme isteği yok", async () => {
    const sonuc = {}; const yaz = jest.fn(async () => 7);
    void kaydiBagla(sonuc, yaz);
    await ciz(<HistorySaveToggle sonuc={sonuc} />);
    expect(isaretli()).toBe(true);
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.queryByText(YOK)).toBeNull();
  });

  it("KRİTİK: işareti kaldır → O kayıt kendi e-postasıyla silinir, durum YAZIYLA söylenir; yeniden koy → bir kez daha yazılır, sonra yeni kimlik silinir", async () => {
    const sonuc = {}; let no = 40; const yaz = jest.fn(async () => ++no); const onDegis = jest.fn();
    void kaydiBagla(sonuc, yaz);
    await ciz(<HistorySaveToggle sonuc={sonuc} onDegis={onDegis} />);
    await bas();
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenLastCalledWith("/ai/log/delete", { id: 41, operator_email: "dr@klinik.com" }, null);
    expect(isaretli()).toBe(false);
    expect(screen.getByText(YOK)).toBeTruthy();
    expect(onDegis).toHaveBeenLastCalledWith(null);
    await bas();
    expect(yaz).toHaveBeenCalledTimes(2);
    expect(isaretli()).toBe(true);
    expect(screen.queryByText(YOK)).toBeNull();
    await expect(onDegis.mock.calls[1][0]).resolves.toBe(42);
    await bas();
    expect(mockPost).toHaveBeenLastCalledWith("/ai/log/delete", { id: 42, operator_email: "dr@klinik.com" }, null);
  });

  it("KRİTİK: sunucu silmeyi reddetti (apiPost nedeni bildirir, null döner) → işaret yerinde, bağ duruyor, düğme yeniden basılır", async () => {
    mockPost.mockResolvedValue(null);
    const sonuc = {}; const onDegis = jest.fn();
    void kaydiBagla(sonuc, async () => 5);
    await ciz(<HistorySaveToggle sonuc={sonuc} onDegis={onDegis} />);
    await bas();
    expect(isaretli()).toBe(true);
    expect(kutu().props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    expect(kayitBagi(sonuc)?.soz).not.toBeNull();
    expect(onDegis).not.toHaveBeenCalled();
    await bas();
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it("GEÇ GELEN KİMLİK: kayıt sürerken kaldırılan işaret kimliği bekler (o sırada kilitli), gelince siler", async () => {
    const sonuc = {}; let coz!: (k: KayitKimligi) => void;
    void kaydiBagla(sonuc, () => new Promise<KayitKimligi>((r) => { coz = r; }));
    await ciz(<HistorySaveToggle sonuc={sonuc} />);
    expect(isaretli()).toBe(true);
    await bas();
    expect(mockPost).not.toHaveBeenCalled();
    expect(kutu().props.accessibilityState).toMatchObject({ checked: true, busy: true, disabled: true });
    await bas(); // kilitli: ikinci basış yeni istek açmaz
    await act(async () => { coz(88); });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenLastCalledWith("/ai/log/delete", { id: 88, operator_email: "dr@klinik.com" }, null);
    expect(isaretli()).toBe(false);
  });

  it("GEÇ GELEN BAŞARISIZLIK: kayıt yazılamadı (null) → satır kalkar; o sırada kaldırılan işaret silme isteği GÖNDERMEZ", async () => {
    const sonuc = {}; let coz!: (k: KayitKimligi) => void; const onDegis = jest.fn();
    void kaydiBagla(sonuc, () => new Promise<KayitKimligi>((r) => { coz = r; }));
    await ciz(<HistorySaveToggle sonuc={sonuc} onDegis={onDegis} />);
    await bas();
    await act(async () => { coz(null); });
    expect(screen.queryByTestId("gecmise-kaydet")).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
    expect(onDegis).not.toHaveBeenCalled();
  });

  it("kaydı olmayan sonuçta (yüz bulunamadı, canlı görüntü) satır YOK", async () => {
    await ciz(<HistorySaveToggle sonuc={{}} />);
    expect(screen.queryByTestId("gecmise-kaydet")).toBeNull();
  });

  it("KRİTİK: ekrandan çıkıp dönünce kaldırılmış işaret kaldırılmış kalır; başka sonucun işareti etkilenmez", async () => {
    const a = {}; const b = {};
    void kaydiBagla(a, async () => 1); void kaydiBagla(b, async () => null);
    const r = await ciz(<HistorySaveToggle sonuc={a} />);
    await bas();
    r.unmount();
    const r2 = await ciz(<HistorySaveToggle sonuc={a} />);
    expect(isaretli()).toBe(false);
    // aynı kart yeni sonuca geçti: yazılamayan kaydın satırı yok; üçüncü sonuç yazıldıysa açık gelir (önceki null onu gizlemez)
    r2.rerender(<HistorySaveToggle sonuc={b} />); await act(async () => undefined);
    expect(screen.queryByTestId("gecmise-kaydet")).toBeNull();
    const c = {}; let coz!: (k: KayitKimligi) => void;
    void kaydiBagla(c, () => new Promise<KayitKimligi>((r) => { coz = r; }));
    r2.rerender(<HistorySaveToggle sonuc={c} />); await act(async () => undefined);
    expect(isaretli()).toBe(true); // yazılırken de: öncekinin başarısızlığı yeni kaydın satırını gizlemez
    await act(async () => { coz(3); });
    expect(isaretli()).toBe(true);
  });

  it("silme sürerken yeni sonuç gelirse onun işareti kilitli DEĞİL", async () => {
    let coz!: (v: unknown) => void;
    mockPost.mockImplementation(() => new Promise((r) => { coz = r; }));
    const a = {}; const b = {};
    void kaydiBagla(a, async () => 1); void kaydiBagla(b, async () => 2);
    const r = await ciz(<HistorySaveToggle sonuc={a} />);
    await bas();
    expect(kutu().props.accessibilityState.busy).toBe(true);
    r.rerender(<HistorySaveToggle sonuc={b} />); await act(async () => undefined);
    expect(kutu().props.accessibilityState).toMatchObject({ checked: true, busy: false, disabled: false });
    await act(async () => { coz({ status: "success" }); });
    expect(isaretli()).toBe(true);
    expect(kayitBagi(a)?.soz).toBeNull();
  });

  it("silme sürerken gelen yeni sonucun `onDegis`'i eski silmeyle TETİKLENMEZ (yeni kaydın PDF düğmesi kalkmaz)", async () => {
    let coz!: (v: unknown) => void;
    mockPost.mockImplementation(() => new Promise((r) => { coz = r; }));
    const a = {}; const b = {}; const onDegis = jest.fn();
    void kaydiBagla(a, async () => 1); void kaydiBagla(b, async () => 2);
    const r = await ciz(<HistorySaveToggle sonuc={a} onDegis={onDegis} />);
    await bas();
    r.rerender(<HistorySaveToggle sonuc={b} onDegis={onDegis} />); await act(async () => undefined);
    await act(async () => { coz({ status: "success" }); });
    expect(onDegis).not.toHaveBeenCalled();
  });

  it.each([
    ["kişi listesi yoksa oturumun e-postası", null, { email: "Sahip@Ev.com" }, "sahip@ev.com"],
    ["oturum da yoksa boş (sunucu nedenini söyler)", null, null, ""],
  ])("%s", async (_ad, kisi, oturum, beklenen) => {
    mockKisi = kisi; mockOturum = oturum;
    const sonuc = {}; void kaydiBagla(sonuc, async () => 9);
    await ciz(<HistorySaveToggle sonuc={sonuc} />);
    await bas();
    expect(mockPost).toHaveBeenLastCalledWith("/ai/log/delete", { id: 9, operator_email: beklenen }, null);
  });

  it("İngilizce", async () => {
    const sonuc = {}; void kaydiBagla(sonuc, async () => 9);
    await ciz(<HistorySaveToggle sonuc={sonuc} />);
    await act(async () => { await i18n.changeLanguage("en"); });
    await act(async () => { fireEvent.press(screen.getByRole("checkbox", { name: "Save to history" })); });
    expect(screen.getByText("This result is not in the history. Tap the box to save it.")).toBeTruthy();
  });
});

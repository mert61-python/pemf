// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-C7 — kart uyumsuzluk bandının açılan ayrıntısı. Çekirdeğin gerekçesi (`device/stm32_id.uyum_karari`) geliştirici metnidir: Türkçe
 * harfsiz, betik adı ve paket baytı taşır. Kullanıcıya gösterilmez (günlükte ve `/api/health`'te kalır); bilinen kodda ayrıntı seçili dilde
 * kataloğdan gelir: ne oluyor, ne yapılacak. Bilinmeyen kodda ve kart güncelleme bandında sunucu metni kalır, İngilizce düğme Türkçe
 * olduğunu söyler (I18NI-A3.7).
 */
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot }),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { StmCompatBand } from "@/components/domain/StmCompatBand";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";
import en from "@/i18n/en/safety.json";
import tr from "@/i18n/tr/safety.json";

const depo = { setItem: async () => undefined };
/** `stm32_id.uyum_karari`nin iki gerekçesi, baytı baytına. */
const RAW = {
  "FW-PAKET": "Kart uygulamanin 121 baytlik paketini SISTEMATIK reddediyor (arada STM_OK olmadan ard arda 3 STM_NACK: CRC). Karttaki firmware "
    + "farkli paket boyu bekliyor (or. 120 baytlik eski saha imaji). HICBIR bobin calismaz. Yapilacak: kart bu surumun firmware'i ile yakilmali "
    + "(tools/dev/stm_flash_cli.py, kullanim: tools/README.md — dogrulama: el sikismada STM_OK, CRC NACK yok).",
  "FW-KIMLIK": "Kart el sikisma dogrulamasina yanit vermedi (kimlik sorgusu yaniti, STM_OK ya da NACK yok) — uyum DOGRULANAMADI. "
    + "Kartin RESET dugmesine basin ya da backend kapaliyken python tools/dev/stm_firmware_id.py calistirin.",
};
const use = async (lang: "tr" | "en") => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec(lang, depo); });
};

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

describe.each([
  ["tr", tr.stmUyum, "Teknik ayrıntı (destek için)", "Teknik ayrıntıyı göster (destek için)"],
  ["en", en.stmUyum, "Technical details (for support)", "Show technical details (for support)"],
] as const)("%s", (lang, words, button, label) => {
  it.each([
    ["FW-PAKET", false, words.ayrintiPaket, lang === "tr" ? /uyumlu değil.*bobin çalışmaz.*yeniden açın.*teknik desteği arayın/ : /not compatible.*no coil will run.*open it again.*call technical support/],
    ["FW-KIMLIK", null, words.ayrintiKimlik, lang === "tr" ? /okunamadı.*teknik desteği arayın/ : /could not be read.*call technical support/],
  ] as const)("KRİTİK: %s ayrıntısı seçili dilde ne olduğunu ve ne yapılacağını yazar; geliştirici metni görünmez", async (kod, uyumlu, detail, says) => {
    await use(lang);
    mockSnapshot = { stm: "online", stmUyum: { uyumlu, kod, mesaj: "x", ayrinti: RAW[kod] } };
    const u = render(<StmCompatBand />);
    expect(u.getByLabelText(label)).toBeTruthy();
    fireEvent.press(u.getByText(button));
    expect(u.getByText(detail)).toBeTruthy();
    expect(detail).toMatch(says);
    expect(u.queryByText(/tools\/|\.py|NACK|STM_OK|SISTEMATIK|DOGRULANAMADI|baytlik/)).toBeNull();
  });
});

it("destek kodu satır sonunda bölünmez: ekranda bölünmez tireyle yazar", () => {
  mockSnapshot = { stm: "online", stmUyum: { uyumlu: false, kod: "FW-PAKET" } };
  const u = render(<StmCompatBand />);
  expect(u.getByText(/\(kod: FW\u2011PAKET\)/)).toBeTruthy();
  expect(u.queryByText(/FW-PAKET/)).toBeNull();
});

it.each([
  ["bilinmeyen kod", { stmUyum: { uyumlu: false, kod: "FW-YENI", mesaj: "Sunucu metni", ayrinti: "Yeni neden" } }, "Yeni neden"],
  ["kart güncelleme bandı", { kartGuncelleme: { kod: "FW-YAKICI", ayrinti: "yakıcı bulunamadı (PATH)" } }, "yakıcı bulunamadı (PATH)"],
])("EN, %s: ayrıntı sunucunun Türkçe metni → düğme ve etiketi Türkçe olduğunu söyler", async (_ad, durum, detail) => {
  await use("en");
  mockSnapshot = { stm: "online", ...durum };
  const u = render(<StmCompatBand />);
  expect(u.getByLabelText("Show technical details (in Turkish, for support)")).toBeTruthy();
  fireEvent.press(u.getByText("Technical details (in Turkish, for support)"));
  expect(u.getByText(detail)).toBeTruthy();
});

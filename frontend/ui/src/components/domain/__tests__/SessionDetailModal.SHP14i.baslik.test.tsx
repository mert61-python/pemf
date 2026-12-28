// Author: mertaygn, cglrgrkn
/**
 * SHP-14 i-başlık (sahip 21-12 telefon turu; R243 D:G5b-4b) — Seans Detayı başlığı 360 px'te "Seans…" KESİLİYORDU: başlık `flex: 1`
 * (taban 0) + `numberOfLines={1}`, yanında "Bu seansın CSV'si" + "Kapat" düğmeleri yeri yiyordu. Artık başlık KÜÇÜLMEZ (içerik genişliği),
 * satır SARAR — düğmeler sığmazsa alt satıra iner; başlık iki satıra kadar kırılabilir, ellipsis YOK.
 * TG2e (tasarım s. 38, 143): dar pencerede düğmeler başlıktan ayrıldı, altta; başlığın yanında yalnız X var. Geniş pencerede başlık kesilmeden sarar.
 * Veri: GERÇEK `/api/history/{id}/details` yanıtı (`__fixtures__/alanDuzeltme.CH3.json`).
 */
import React from "react";
import { render, waitFor, within } from "@testing-library/react-native";
import i18n from "i18next";
import { StyleSheet } from "react-native";

const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(),
  platformAlert: jest.fn(),
}));

import { setWindow } from "@/components/domain/__tests__/windowSize";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CH3: any = require("../../../screens/__tests__/__fixtures__/alanDuzeltme.CH3.json");
type Dugum = { props: { style?: unknown; numberOfLines?: number }; parent: Dugum | null };
const stil = (d: Dugum) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;

describe("SHP-14 i-başlık — Seans Detayı başlığı kesilmez", () => {
  const ac = async () => {
    mockApiGet.mockResolvedValue(CH3.eski);
    const u = render(<SessionDetailModal visible sessionId={CH3.eski.session.id} onClose={() => {}} onPdf={() => {}} />);
    await waitFor(() => expect(u.queryByTestId("seans-detay-csv")).not.toBeNull());
    return u;
  };
  /** Başlık satırındaki düğmelerin kimlikleri. */
  const satirDugmeleri = (baslik: Dugum) => {
    let satir: Dugum | null = baslik.parent;
    while (satir && stil(satir).flexDirection !== "row") satir = satir.parent;
    expect(satir).not.toBeNull();
    const icinde = within(satir as never);
    return ["seans-detay-pdf", "seans-detay-csv", "seans-detay-close"].filter((id) => icinde.queryByTestId(id));
  };

  it("KRİTİK (telefon): başlık tek satıra kilitli değil, kırpılmaz; yanında yalnız X — PDF ile CSV altta", async () => {
    setWindow(360, 780);
    const u = await ac();
    const baslik = u.getByText(i18n.t("seans.detay.baslik")) as unknown as Dugum;
    expect(baslik.props.numberOfLines).toBeUndefined();
    expect(satirDugmeleri(baslik)).toEqual(["seans-detay-close"]);
    expect(within(u.getByTestId("seans-detay-govde")).queryByTestId("seans-detay-csv")).toBeNull(); // kaydırılan gövdede değil, hep görünür
  });

  it("geniş pencere: başlıkta hastanın adı da yazar, kırpılmaz; PDF ve CSV yanında", async () => {
    setWindow(1280);
    const u = await ac();
    const baslik = u.getByText(`${i18n.t("seans.detay.baslik")} — ${CH3.eski.session.patient_name}`) as unknown as Dugum;
    expect(baslik.props.numberOfLines).toBeUndefined();
    expect(satirDugmeleri(baslik)).toEqual(["seans-detay-pdf", "seans-detay-csv", "seans-detay-close"]);
  });
});

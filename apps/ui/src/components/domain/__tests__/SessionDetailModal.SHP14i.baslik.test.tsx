// Author: mertaygn, cglrgrkn
/**
 * SHP-14 i-başlık (sahip 21-12 telefon turu; R243 D:G5b-4b) — Seans Detayı başlığı 360 px'te "Seans…" KESİLİYORDU: başlık `flex: 1`
 * (taban 0) + `numberOfLines={1}`, yanında "Bu seansın CSV'si" + "Kapat" düğmeleri yeri yiyordu. Artık başlık KÜÇÜLMEZ (içerik genişliği),
 * satır SARAR — düğmeler sığmazsa alt satıra iner; başlık iki satıra kadar kırılabilir, ellipsis YOK.
 * Veri: GERÇEK `/api/history/{id}/details` yanıtı (`__fixtures__/alanDuzeltme.CH3.json`).
 */
import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import { StyleSheet } from "react-native";

const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(),
  platformAlert: jest.fn(),
}));

import { SessionDetailModal } from "@/components/domain/SessionDetailModal";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CH3: any = require("../../../screens/__tests__/__fixtures__/alanDuzeltme.CH3.json");
type Dugum = { props: { style?: unknown; numberOfLines?: number }; parent: Dugum | null };
const stil = (d: Dugum) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;

describe("SHP-14 i-başlık — Seans Detayı başlığı kesilmez", () => {
  it("KRİTİK: başlık küçülmez (flex: 1 / flexShrink yok), tek satıra kilitli değil; başlık satırı SARAR", async () => {
    mockApiGet.mockResolvedValue(CH3.eski);
    const u = render(<SessionDetailModal visible sessionId={CH3.eski.session.id} onClose={() => {}} />);
    await waitFor(() => expect(u.queryByTestId("seans-detay-csv")).not.toBeNull());
    const baslik = u.getByText(i18n.t("seans.detay.baslik")) as unknown as Dugum;
    const s = stil(baslik);
    expect(s.flex).toBeUndefined();
    expect(s.flexShrink).toBe(0);
    expect(baslik.props.numberOfLines === undefined || baslik.props.numberOfLines >= 2).toBe(true);
    let satir: Dugum | null = baslik.parent;
    while (satir && stil(satir).flexDirection !== "row") satir = satir.parent;
    expect(satir).not.toBeNull();
    expect(stil(satir!).flexWrap).toBe("wrap");
  });
});

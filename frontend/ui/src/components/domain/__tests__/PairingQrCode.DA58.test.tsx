// Author: mertaygn, cglrgrkn
/** DA-58 — the QR picture on the device screen: drawn only for a real pairing code (the code arrives late and can be missing), with a name for screen readers. */
import React from "react";
import { render } from "@testing-library/react-native";
import { PairingQrCode } from "@/components/domain/PairingQrCode";

it("kod varken karekod ve ne yapılacağı yazar; kod gelmediyse ya da bozuksa hiçbir şey çizilmez", () => {
  const u = render(<PairingQrCode code="48NCY487" />);
  expect(u.getByLabelText("Eşleştirme karekodu")).toBeTruthy();
  expect(u.getByText(/Karekodu okut/)).toBeTruthy();
  for (const bad of ["", "abc"]) {
    u.rerender(<PairingQrCode code={bad} />);
    expect(u.toJSON()).toBeNull();
  }
});

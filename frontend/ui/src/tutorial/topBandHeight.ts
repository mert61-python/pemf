// Author: mertaygn, cglrgrkn
/**
 * DA-37 (INC-A-70, PLT-6) — telefonda tanıtım şeridi + balonun ölçülen yüksekliği. Bant uygulamayı aşağı iter; kabuk başlığının pencere içindeki
 * yerini bundan hesaplar (ileti başlığı örtmesin). Klavye payı pencerenin altından ölçülür, bandı bilmesi gerekmez (`KeyboardRoom`).
 */
import { createContext } from "react";

export const TopBandHeightContext = createContext(0);

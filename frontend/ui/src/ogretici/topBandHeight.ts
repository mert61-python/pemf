// Author: mertaygn, cglrgrkn
/**
 * DA-37 (INC-A-70, PLT-6) — telefonda tanıtım şeridi + balonun ölçülen yüksekliği. Bant uygulamayı aşağı iter; `KeyboardAvoidingView` ise kendi
 * yerini ebeveynine göre bilir → bu kadar az yükselir ve yazılan kutu klavyenin altında kalırdı. Kabuk bunu `keyboardVerticalOffset` olarak verir.
 */
import { createContext } from "react";

export const TopBandHeightContext = createContext(0);

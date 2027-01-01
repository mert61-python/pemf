// Author: mertaygn, cglrgrkn
import { Square, type LucideProps } from "lucide-react-native";

/** "Durdur" simgesi: içi DOLU kare. İçi boş kare, işaretlenmemiş onay kutusundan ayırt edilmiyordu (Seans satırı, Geçmiş rozeti). */
export function StopSquare(props: LucideProps) {
  return <Square {...props} fill={props.color} />;
}

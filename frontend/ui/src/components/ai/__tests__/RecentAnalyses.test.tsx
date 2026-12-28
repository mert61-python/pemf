// Author: mertaygn, cglrgrkn
/** Son analizler: seçili hayvanın yan paneli ve araştırmanın listesi; kayıt yoksa çizilmez, eksik alanlı eski kayıt boş ayraç bırakmaz. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { fireEvent, render, screen } from "@testing-library/react-native";
import { Cat } from "lucide-react-native";
import { PatientAnalysesPanel, RecentAnalysesList, type ModuleLookup } from "@/components/ai/RecentAnalyses";
import { tarihMetni, tarihSaatMetni } from "@/utils/tarihBicimi";

type Node = ReturnType<typeof screen.getByTestId>;

beforeEach(() => { mockWindow.now = { width: 1440, height: 900, shellKind: "sidebar", contentWidth: 1150 }; });
const WHEN = "2026-12-20T10:30:00Z";
const lookup: ModuleLookup = (id) => (id === "landmark" ? { label: "Yüz Ağrısı", icon: Cat } : undefined);
const records = [
  { id: 1, module_id: "landmark", module_label: "Yüz Ağrısı (FGS)", patient_name: "Pamuk", result_summary: "FGS 4/10", created_at: WHEN },
  { module_id: "eski", module_label: "Eski Modül", result_summary: "FGS null/10 (Kedi yüzü tespit edilemedi)" },
  { module_id: "adsiz", result_summary: "Sonuç" },
  { result_summary: null },
];
const texts = () => screen.root.findAll((n: Node) => n.type === ("Text" as never)).map((n: Node) => [n.props.children].flat().join(""));

it("kayıt yoksa ne panel ne liste çizilir", () => {
  render(<><PatientAnalysesPanel title="Pamuk · son analiz" records={[]} lookup={lookup} /><RecentAnalysesList title="Son analizler" allLabel="Tümü" onAll={jest.fn()} records={[]} lookup={lookup} /></>);
  expect(screen.toJSON()).toBeNull();
});

it("yan panel: tarih · modülün ekrandaki adı, yanında özet; tanınmayan modülde kaydın adı, o da yoksa kimliği", () => {
  render(<PatientAnalysesPanel testID="son" title="Pamuk · son analiz" records={records} lookup={lookup} />);
  expect(texts()).toEqual(["Pamuk · son analiz", `${tarihMetni(WHEN)} · Yüz Ağrısı`, "FGS 4/10", "Eski Modül", "Kedi yüzü bulunamadı", "adsiz", "Sonuç", "", ""]);
});

it("liste: örnek · özet, sağda tarih ve saat; tanınan modülün simgesi; 'Tümü' geçmişe götürür", () => {
  const all = jest.fn();
  render(<RecentAnalysesList testID="son" title="Son analizler" allLabel="Tümü" onAll={all} records={records} lookup={lookup} />);
  expect(texts()).toEqual(["Son analizler", "Tümü", "Yüz Ağrısı", "Pamuk · FGS 4/10", tarihSaatMetni(WHEN), "Eski Modül", "Kedi yüzü bulunamadı", "adsiz", "Sonuç", ""]);
  expect(screen.UNSAFE_queryAllByType(Cat)).toHaveLength(1);
  fireEvent.press(screen.getByText("Tümü"));
  expect(all).toHaveBeenCalledTimes(1);
});

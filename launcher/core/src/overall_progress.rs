// Author: mertaygn, cglrgrkn
//! BG97 (istem 143 DC): indirmenin TEK toplam yüzdesi. Çekirdek her paketi kendi 0–100'üyle bildirir → çubuk her pakette baştan başlıyor, "Devam
//! Et" sonrası %75'ten %9'a düşüyordu. Akış başında `Progress::Plan` paket boyutlarını ve diskte DURAN kısmı (önbellek · `.part`) söyler; bu
//! modül sonraki olaylara toplamı ekler. Arayüz yalnız SON anlık görüntüyü okur (150 ms yoklama) → toplam her görüntünün içinde olmalıdır.

use crate::flow::Progress;

/// Akışın bir paketi: çekirdek etiketi (`deps`, `app`, `vet`, `vet-p2`), boyutu, diskte duran kısmı.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PlanItem {
    pub what: String,
    pub size: u64,
    pub done: u64,
}

/// Olay sırasını izleyen toplayıcı (akış başına bir tane; `Plan` gelince baştan kurulur).
#[derive(Debug, Default)]
pub struct OverallProgress {
    packages: Vec<PlanItem>,
}

/// Kullanıcının gördüğü ad grubu: uygulama iki paketle (`deps` + `app`), büyük profil parçalarla (`vet`, `vet-p2`) iner.
pub(crate) fn group(what: &str) -> &str {
    if matches!(what, "deps" | "app" | "base") {
        return "app";
    }
    match what.rsplit_once("-p") {
        Some((name, no)) if !no.is_empty() && no.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => what,
    }
}

impl OverallProgress {
    /// Olayı işle → arayüze gidecek görüntü (`Plan`ın kendisi gösterilmez). Paket plandaysa eklenen alanlar: `overall_done` /
    /// `overall_total` (bayt) ve `no` / `count` (kendi grubunda kaçıncı: "Uygulama indiriliyor (1/2)").
    pub fn annotate(&mut self, p: &Progress) -> Option<serde_json::Value> {
        let what = match p {
            Progress::Plan { packages } => {
                self.packages = packages.clone();
                return None;
            }
            Progress::Downloading { what, done, .. } => self.mark(what, Some(*done)),
            Progress::Verifying { what } | Progress::Cached { what } => self.mark(what, None),
            Progress::Reconnecting { what, .. } | Progress::Extracting { what } => what,
            _ => "",
        };
        let mut v = serde_json::to_value(p).ok()?;
        let total: u64 = self.packages.iter().map(|i| i.size).sum();
        if total > 0 && self.packages.iter().any(|i| i.what == what) {
            let same: Vec<&PlanItem> = self.packages.iter().filter(|i| group(&i.what) == group(what)).collect();
            v["overall_done"] = self.packages.iter().map(|i| i.done).sum::<u64>().into();
            v["overall_total"] = total.into();
            v["no"] = same.iter().take_while(|i| i.what != what).count().saturating_add(1).into();
            v["count"] = same.len().into();
        }
        Some(v)
    }

    /// Paketin inen kısmı (`None` = tamamı).
    fn mark<'a>(&mut self, what: &'a str, done: Option<u64>) -> &'a str {
        for i in self.packages.iter_mut().filter(|i| i.what == what) {
            i.done = done.unwrap_or(i.size).min(i.size);
        }
        what
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(what: &str, size: u64, done: u64) -> PlanItem {
        PlanItem { what: what.into(), size, done }
    }

    fn numbers(v: Option<serde_json::Value>) -> [u64; 4] {
        let v = v.expect("görüntü yok");
        ["overall_done", "overall_total", "no", "count"].map(|a| v[a].as_u64().unwrap_or(u64::MAX))
    }

    /// BG97: iki uygulama paketi + parçalı profil tek toplamda; paket değişince toplam GERİ GİTMEZ, sıra kendi grubunda sayılır.
    #[test]
    fn KRITIK_BG97_toplam_paketler_arasinda_geri_gitmez_sira_kendi_grubunda() {
        let mut o = OverallProgress::default();
        let packages = vec![item("deps", 600, 0), item("app", 200, 0), item("vet", 100, 0), item("vet-p2", 100, 0)];
        assert!(o.annotate(&Progress::Plan { packages }).is_none(), "plan olayı ekrana gitmemeli");
        let down = |what: &str, done, total| Progress::Downloading { what: what.into(), done, total };
        assert_eq!(numbers(o.annotate(&down("deps", 300, 600))), [300, 1000, 1, 2]);
        assert_eq!(numbers(o.annotate(&Progress::Verifying { what: "deps".into() })), [600, 1000, 1, 2]);
        assert_eq!(numbers(o.annotate(&down("app", 10, 200))), [610, 1000, 2, 2]);
        assert_eq!(numbers(o.annotate(&Progress::Reconnecting { what: "app".into(), attempt: 1, max: 6 })), [610, 1000, 2, 2]);
        assert_eq!(numbers(o.annotate(&Progress::Cached { what: "app".into() })), [800, 1000, 2, 2]);
        assert_eq!(numbers(o.annotate(&Progress::Extracting { what: "app".into() })), [800, 1000, 2, 2]);
        assert_eq!(numbers(o.annotate(&down("vet-p2", 500, 0))), [900, 1000, 2, 2], "bildirilen boyutu aşan indirme toplamı şişirmemeli");
    }

    /// "Devam Et": diskte duran kısım (önbellek + `.part`) baştan sayılır → %75 → %9 düşüşü olmaz.
    #[test]
    fn KRITIK_BG97_devam_eden_akista_diskteki_kisim_bastan_sayilir() {
        let mut o = OverallProgress::default();
        let _ = o.annotate(&Progress::Plan { packages: vec![item("deps", 600, 600), item("app", 200, 150)] });
        let v = o.annotate(&Progress::Downloading { what: "app".into(), done: 151, total: 200 });
        assert_eq!(numbers(v), [751, 800, 2, 2]);
    }

    /// Plan bilinmiyorsa (başlatıcının kendi güncellemesi) ya da olay pakete ait değilse alan EKLENMEZ; ham olay aynen gider.
    #[test]
    fn plansiz_ya_da_paketsiz_olay_oldugu_gibi_gider() {
        let mut o = OverallProgress::default();
        let raw = Progress::Downloading { what: "Güncelleme".into(), done: 1, total: 2 };
        assert_eq!(o.annotate(&raw), serde_json::to_value(&raw).ok());
        let _ = o.annotate(&Progress::Plan { packages: vec![item("home", 10, 0)] });
        assert_eq!(o.annotate(&raw), serde_json::to_value(&raw).ok(), "plan dışı paket toplamla gitmemeli");
        let ready = Progress::Ready { url: "u".into() };
        assert_eq!(o.annotate(&ready), serde_json::to_value(&ready).ok());
        let _ = o.annotate(&Progress::Plan { packages: vec![item("home", 0, 0)] });
        assert!(o.annotate(&Progress::Cached { what: "home".into() }).unwrap()["overall_total"].is_null(), "boyut bilinmiyorsa yüzde uydurulmaz");
    }

    #[test]
    fn grup_adi_parca_ekini_atar_profil_adini_bozmaz() {
        for (what, name) in [("deps", "app"), ("app", "app"), ("base", "app"), ("vet-p12", "vet"), ("vet", "vet"), ("x-p", "x-p"), ("x-pro", "x-pro")] {
            assert_eq!(group(what), name, "{what}");
        }
    }
}

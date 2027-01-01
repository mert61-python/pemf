// F-5 (prod-readiness): Expo `web.output: "single"` (SPA) modunda `app/+html.tsx` YOK SAYILIR →
// export sonrası üretilen dist/index.html'i düzelt: lang="tr" (UI %100 Türkçe; ekran-okuyucu
// telaffuzu + SEO) + tek-satır description + favicon (backend `/favicon.ico` sunar).
// Kullanım: `npm run export:web` (node scripts/export-web.js && node scripts/postexport-web.js).
const fs = require("fs");
const path = require("path");

const f = path.join("dist", "index.html");
if (!fs.existsSync(f)) {
  console.error("postexport-web: dist/index.html YOK — önce `expo export --platform web`.");
  process.exit(1);
}
let h = fs.readFileSync(f, "utf8");
const before = h;

// 1) lang=tr (Expo varsayılanı "en"; UI Türkçe)
// #113: her iki tırnak stilini eşle (Expo gelecekte tek-tırnak emisyonu yaparsa lang=en kalmasın).
h = h.replace(/<html\s+lang=("[a-zA-Z-]+"|'[a-zA-Z-]+')/i, '<html lang="tr"');
if (!/<html\s+lang=/.test(h)) h = h.replace(/<html(\s|>)/, '<html lang="tr"$1');

// 2) description + favicon (yoksa <head> kapanışından önce ekle)
const inject = [];
// SHP-9 (f): koyu tema — tarayıcı kaydırma çubuğunu ve yerli denetimleri ilk karede (betik yüklenmeden) koyu çizsin.
if (!/name="color-scheme"/.test(h)) inject.push('<meta name="color-scheme" content="dark">');
if (!/color-scheme:\s*dark/.test(h)) inject.push("<style>:root { color-scheme: dark; }</style>");
// Çizgi simgeler (svg) uzun yazının yanında ezilmesin: tarayıcı svg'yi küçültür, telefon uygulaması küçültmez.
if (!/svg \{ flex-shrink/.test(h)) inject.push("<style>svg { flex-shrink: 0; }</style>");
// Şifre kutusunda bizim göster / gizle düğmemiz varken Edge / WebView2 kendi gözünü de çiziyordu; düğmesiz kutuda onunki kalır.
if (!/::-ms-reveal/.test(h)) inject.push("<style>input:not(:last-child)::-ms-reveal { display: none; }</style>");
// Kamera önizlemesi aynalanmaz: bilgisayar kamerası yönünü bildirmediği için ön kamera sayılıp aynalanıyordu; analiz edilen kare ise düzdür.
if (!/video \{ transform: none/.test(h)) inject.push("<style>video { transform: none !important; }</style>");
if (!/name="description"/.test(h))
  inject.push('<meta name="description" content="PEMF Vet — veteriner PEMF terapi cihazı kontrol konsolu.">');
if (!/rel="icon"/.test(h)) inject.push('<link rel="icon" href="/favicon.ico">');
if (inject.length) h = h.replace("</head>", "  " + inject.join("\n  ") + "\n</head>");

if (h !== before) {
  fs.writeFileSync(f, h);
  console.log("postexport-web: lang=tr + description + favicon + color-scheme + simge kuralı uygulandı → dist/index.html");
} else {
  console.log("postexport-web: değişiklik gerekmedi (zaten uygulanmış).");
}

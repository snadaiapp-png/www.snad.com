// Generates branded SVG product images (lightweight, retina-safe) into public/img/products.
// Dev/demo assets — real stores upload images via the Media Library.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'public', 'img', 'products');

const PRODUCTS = [
  { slug: 'snad-pos-pro', ar: 'نقطة بيع SNAD Pro', en: 'SNAD POS Pro', icon: 'pos', c1: '#0f766e', c2: '#134e4a' },
  { slug: 'snad-pos-lite', ar: 'نقطة بيع SNAD Lite', en: 'SNAD POS Lite', icon: 'pos', c1: '#0e7490', c2: '#164e63' },
  { slug: 'snad-ai-edge', ar: 'وحدة SNAD Edge', en: 'SNAD AI Edge', icon: 'ai', c1: '#7c3aed', c2: '#4c1d95' },
  { slug: 'snad-cloud-monthly', ar: 'اشتراك سحابي شهري', en: 'Cloud Monthly', icon: 'cloud', c1: '#2563eb', c2: '#1e3a8a' },
  { slug: 'snad-cloud-yearly', ar: 'اشتراك سحابي سنوي', en: 'Cloud Yearly', icon: 'cloud', c1: '#1d4ed8', c2: '#172554' },
  { slug: 'snad-kds', ar: 'شاشة مطبخ KDS', en: 'Kitchen Display', icon: 'screen', c1: '#b45309', c2: '#7c2d12' },
  { slug: 'snad-scanner', ar: 'قارئ باركود لاسلكي', en: 'Wireless Scanner', icon: 'scanner', c1: '#0369a1', c2: '#0c4a6e' },
  { slug: 'snad-drawer', ar: 'درج نقدية معدني', en: 'Cash Drawer', icon: 'drawer', c1: '#475569', c2: '#1e293b' },
  { slug: 'snad-rolls-50', ar: 'لفات فواتير حرارية', en: 'Thermal Rolls', icon: 'rolls', c1: '#047857', c2: '#064e3b' },
  { slug: 'snad-whatsapp-link', ar: 'ربط واتساب للأعمال', en: 'WhatsApp Link', icon: 'chat', c1: '#059669', c2: '#064e3b' },
];

function deviceSVG(c1, c2, label, variant) {
  const screenW = variant === 2 ? 300 : 340;
  const tilt = variant === 3 ? ' rotate(-4 400 300)' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600" role="img" aria-label="${label}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
  <linearGradient id="screen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f172a"/><stop offset="1" stop-color="#1e293b"/></linearGradient>
</defs>
<rect width="800" height="600" fill="url(#bg)"/>
<circle cx="120" cy="90" r="150" fill="#ffffff" opacity="0.06"/>
<circle cx="700" cy="540" r="190" fill="#ffffff" opacity="0.05"/>
<g transform="translate(230 140)${tilt}">
  <rect x="10" y="0" width="${screenW}" height="240" rx="16" fill="#0b1220"/>
  <rect x="24" y="16" width="${screenW - 48}" height="192" rx="8" fill="url(#screen)"/>
  <rect x="40" y="34" width="150" height="16" rx="8" fill="#14b8a6" opacity="0.9"/>
  <rect x="40" y="62" width="${screenW - 100}" height="10" rx="5" fill="#334155"/>
  <rect x="40" y="82" width="${screenW - 130}" height="10" rx="5" fill="#334155"/>
  <rect x="40" y="102" width="${screenW - 90}" height="10" rx="5" fill="#334155"/>
  <rect x="40" y="140" width="110" height="34" rx="8" fill="#14b8a6"/>
  <rect x="0" y="240" width="${screenW + 20}" height="26" rx="10" fill="#0b1220"/>
  ${variant !== 2 ? '<rect x="60" y="286" width="220" height="26" rx="6" fill="#0b1220"/><circle cx="290" cy="299" r="12" fill="#14b8a6"/>' : '<rect x="120" y="286" width="140" height="40" rx="8" fill="#0b1220"/><rect x="140" y="300" width="100" height="12" rx="6" fill="#334155"/>'}
</g>
<text x="400" y="510" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="30" font-weight="700" fill="#ffffff" direction="rtl">${label}</text>
<text x="400" y="548" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="16" fill="#ffffff" opacity="0.75">SNAD — Ultra Commerce</text>
</svg>`;
}

function moduleSVG(c1, c2, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600" role="img" aria-label="${label}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#bg)"/>
<g transform="translate(260 150)">
  <rect x="0" y="0" width="280" height="300" rx="24" fill="#0b1220"/>
  <rect x="18" y="18" width="244" height="120" rx="12" fill="#111827"/>
  <polyline points="40,120 90,80 140,100 190,55 240,70" stroke="#a78bfa" stroke-width="6" fill="none" stroke-linecap="round"/>
  <circle cx="240" cy="70" r="10" fill="#f59e0b"/>
  <rect x="18" y="160" width="110" height="44" rx="10" fill="#1f2937"/><text x="73" y="190" text-anchor="middle" font-size="20" fill="#a78bfa" font-family="monospace">AI</text>
  <rect x="152" y="160" width="110" height="44" rx="10" fill="#1f2937"/><text x="207" y="190" text-anchor="middle" font-size="20" fill="#34d399" font-family="monospace">ML</text>
  <rect x="18" y="226" width="244" height="14" rx="7" fill="#1f2937"/><rect x="18" y="256" width="180" height="14" rx="7" fill="#1f2937"/>
</g>
<text x="400" y="520" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="30" font-weight="700" fill="#ffffff">${label}</text>
</svg>`;
}

function cloudSVG(c1, c2, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600" role="img" aria-label="${label}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#bg)"/>
<g transform="translate(250 170)" fill="#ffffff" opacity="0.95">
  <path d="M90 130 a55 55 0 0 1 8 -109 a70 70 0 0 1 130 -20 a60 60 0 0 1 22 129 z"/>
</g>
<g stroke="#bfdbfe" stroke-width="8" stroke-linecap="round" opacity="0.9">
  <line x1="400" y1="330" x2="400" y2="430"/><line x1="340" y1="370" x2="310" y2="430"/><line x1="460" y1="370" x2="490" y2="430"/>
</g>
<rect x="300" y="430" width="200" height="46" rx="14" fill="#0b1220"/><text x="400" y="461" text-anchor="middle" font-size="22" fill="#93c5fd" font-family="monospace">99.9% SLA</text>
<text x="400" y="530" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="30" font-weight="700" fill="#ffffff">${label}</text>
</svg>`;
}

function simpleSVG(c1, c2, label, kind) {
  const shapes = {
    scanner: '<g transform="translate(270 160)"><rect x="0" y="60" width="150" height="260" rx="40" fill="#0b1220"/><rect x="30" y="90" width="90" height="90" rx="18" fill="#1e293b"/><rect x="48" y="108" width="54" height="54" rx="10" fill="#38bdf8"/><rect x="40" y="220" width="70" height="16" rx="8" fill="#334155"/><path d="M 300 90 L 380 130 L 340 220" stroke="#38bdf8" stroke-width="6" fill="none" stroke-dasharray="14 10"/></g>',
    drawer: '<g transform="translate(260 180)"><rect x="0" y="0" width="280" height="240" rx="14" fill="#0b1220"/><rect x="14" y="14" width="252" height="96" rx="8" fill="#1e293b"/><rect x="14" y="128" width="252" height="96" rx="8" fill="#1e293b"/><circle cx="140" cy="62" r="18" fill="#38bdf8"/><circle cx="140" cy="176" r="18" fill="#38bdf8"/></g>',
    rolls: '<g transform="translate(280 150)"><circle cx="110" cy="130" r="100" fill="#0b1220"/><circle cx="110" cy="130" r="58" fill="#1e293b"/><circle cx="110" cy="130" r="20" fill="#38bdf8"/><rect x="220" y="60" width="120" height="160" rx="10" fill="#0b1220" opacity="0.85"/><line x1="240" y1="90" x2="320" y2="90" stroke="#334155" stroke-width="8"/></g>',
    chat: '<g transform="translate(250 160)"><rect x="0" y="0" width="300" height="200" rx="30" fill="#0b1220"/><rect x="40" y="50" width="170" height="16" rx="8" fill="#334155"/><rect x="40" y="80" width="220" height="16" rx="8" fill="#334155"/><rect x="40" y="110" width="130" height="16" rx="8" fill="#34d399"/><path d="M 90 200 L 90 240 L 140 200 z" fill="#0b1220"/><rect x="150" y="220" width="260" height="90" rx="24" fill="#111827"/><rect x="180" y="250" width="150" height="14" rx="7" fill="#334155"/><rect x="180" y="276" width="100" height="14" rx="7" fill="#34d399"/></g>',
    screen: '<g transform="translate(240 170)"><rect x="0" y="0" width="320" height="230" rx="14" fill="#0b1220"/><rect x="16" y="16" width="288" height="170" rx="8" fill="#111827"/><rect x="30" y="30" width="120" height="14" rx="7" fill="#f59e0b"/><rect x="30" y="56" width="250" height="10" rx="5" fill="#1f2937"/><rect x="30" y="76" width="220" height="10" rx="5" fill="#1f2937"/><rect x="30" y="96" width="240" height="10" rx="5" fill="#1f2937"/><rect x="30" y="130" width="90" height="30" rx="8" fill="#f59e0b"/><rect x="130" y="230" width="60" height="16" fill="#0b1220"/><rect x="90" y="246" width="140" height="12" rx="6" fill="#0b1220"/></g>',
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600" role="img" aria-label="${label}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#bg)"/>
<circle cx="640" cy="120" r="140" fill="#ffffff" opacity="0.06"/>
${shapes[kind]}
<text x="400" y="520" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="30" font-weight="700" fill="#ffffff">${label}</text>
</svg>`;
}

function svgFor(p, variant) {
  const label = `${p.ar}${variant === 2 ? ' — منظور جانبي' : variant === 3 ? ' — التفاصيل' : ''}`;
  if (p.icon === 'pos') return deviceSVG(p.c1, p.c2, label, String(variant));
  if (p.icon === 'ai') return moduleSVG(p.c1, p.c2, label);
  if (p.icon === 'cloud') return cloudSVG(p.c1, p.c2, label);
  return simpleSVG(p.c1, p.c2, label, p.icon);
}

function posterSVG(p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.c1}"/><stop offset="1" stop-color="${p.c2}"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#bg)"/>
<circle cx="1100" cy="120" r="180" fill="#ffffff" opacity="0.05"/>
<circle cx="200" cy="600" r="220" fill="#000000" opacity="0.15"/>
<circle cx="640" cy="330" r="86" fill="#ffffff" opacity="0.92"/>
<path d="M 615 290 L 615 370 L 685 330 z" fill="${p.c1}"/>
<text x="640" y="510" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="42" font-weight="800" fill="#ffffff">${p.ar} — فيديو تعريفي</text>
<text x="640" y="560" text-anchor="middle" font-family="Segoe UI, Tahoma, sans-serif" font-size="20" fill="#ffffff" opacity="0.75">اضغط للتشغيل — الصوت غير مفعّل تلقائيًا</text>
</svg>`;
}

export function genProductImages() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const p of PRODUCTS) {
    fs.writeFileSync(path.join(OUT, `${p.slug}.svg`), svgFor(p, 1));
    fs.writeFileSync(path.join(OUT, `${p.slug}-2.svg`), svgFor(p, 2));
    fs.writeFileSync(path.join(OUT, `${p.slug}-3.svg`), svgFor(p, 3));
    fs.writeFileSync(path.join(OUT, `${p.slug}-poster.svg`), posterSVG(p));
  }
  fs.mkdirSync(path.join(__dirname, '..', 'public', 'media', 'demo'), { recursive: true });
  console.log(`[seed-images] generated ${PRODUCTS.length * 4} SVG assets into public/img/products`);
}

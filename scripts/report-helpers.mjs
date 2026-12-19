// SANAD report helpers — R1 cover recipe adapted for Arabic RTL + SANAD brand palette.
// Follows docx skill design-system.md: calcTitleLayout, splitTitleLines, calcCoverSpacing,
// cover section margin:0, wrapper 16838 exact, allNoBorders.
import {
  Paragraph, TextRun, Table, TableRow, TableCell, BorderStyle,
  WidthType, ShadingType, TableLayoutType,
} from "docx";

export const NB = { style: BorderStyle.NONE, size: 0, color: "auto" };
export const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
export const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

// SANAD brand palette (from official SDS tokens — snad-repo design system)
export const SANAD = {
  bg: "0E3D38",            // Dark Petroleum Green — official primary
  accent: "D4AF37",        // Royal Polished Gold — official accent
  primary: "0E3D38",
  cover: { titleColor: "FFFFFF", subtitleColor: "C3CECD", metaColor: "E7ECEB", footerColor: "9FB1AF" },
  table: { headerBg: "0E3D38", headerText: "FFFFFF", accentLine: "D4AF37", innerLine: "E5E2DA", surface: "F4F1EA" },
  ok: "1E7D46", warn: "9A6A14", block: "A03328", info: "1D5A8A", ink: "16211F", soft: "46544F",
};

const AR_FONT = { ascii: "Arial", hAnsi: "Arial", cs: "Arial" };

/* ---------------- calcTitleLayout (design-system.md) ---------------- */
function splitTitleLines(title, charsPerLine) {
  if (title.length <= charsPerLine) return [title];
  const breakAfter = new Set([..."،。؛:!؟", ..."-_—–·/", ..." \t"]);
  const lines = [];
  let remaining = title;
  while (remaining.length > charsPerLine) {
    let breakAt = -1;
    for (let i = charsPerLine; i >= Math.floor(charsPerLine * 0.6); i--) {
      if (i < remaining.length && breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
    }
    if (breakAt === -1) {
      const limit = Math.min(remaining.length, Math.ceil(charsPerLine * 1.3));
      for (let i = charsPerLine + 1; i < limit; i++) {
        if (breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
      }
    }
    if (breakAt === -1) breakAt = charsPerLine;
    lines.push(remaining.slice(0, breakAt).trim());
    remaining = remaining.slice(breakAt).trim();
  }
  if (remaining) lines.push(remaining);
  if (lines.length > 1 && lines[lines.length - 1].length <= 2) {
    const last = lines.pop();
    lines[lines.length - 1] += " " + last;
  }
  return lines;
}

export function calcTitleLayout(title, maxWidthTwips, preferredPt = 40, minPt = 24) {
  // Arabic chars are narrower than CJK; use pt*13 as average char width (Arial Arabic)
  const charWidth = (pt) => pt * 13;
  const charsPerLine = (pt) => Math.floor(maxWidthTwips / charWidth(pt));
  let titlePt = preferredPt;
  let lines;
  while (titlePt >= minPt) {
    const cpl = charsPerLine(titlePt);
    if (cpl < 2) { titlePt -= 2; continue; }
    lines = splitTitleLines(title, cpl);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) {
    lines = splitTitleLines(title, charsPerLine(minPt));
    titlePt = minPt;
  }
  return { titlePt, titleLines: lines };
}

export function calcCoverSpacing(params) {
  const {
    titleLineCount = 1, titlePt = 36, hasSubtitle = false,
    hasEnglishLabel = false, metaLineCount = 0,
    fixedHeight = 800, pageHeight = 16838,
    marginTop = 0, marginBottom = 0,
  } = params;
  const SAFETY = 1200;
  const usableHeight = pageHeight - marginTop - marginBottom - SAFETY;
  const titleHeight = titleLineCount * (titlePt * 23 + 200);
  const subtitleHeight = hasSubtitle ? (12 * 23 + 600) : 0;
  const englishLabelHeight = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaHeight = metaLineCount * (10 * 23 + 100);
  const implicitParaHeight = 3 * 300;
  const contentHeight = titleHeight + subtitleHeight + englishLabelHeight + metaHeight + fixedHeight + implicitParaHeight;
  const remainingSpace = usableHeight - contentHeight;
  const safeRemaining = Math.max(remainingSpace, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(safeRemaining * 0.45);
  const rawBottom = Math.floor(safeRemaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  const midSpacing = Math.max(safeRemaining - topSpacing - bottomSpacing, 0);
  return { topSpacing, midSpacing, bottomSpacing };
}

/* ---------------- R1 cover — RTL adaptation ---------------- */
export function buildCoverR1RTL(config) {
  const P = config.palette;
  const padR = 1200, padL = 800; // RTL: main text block indents from the right
  const availableWidth = 11906 - padR - padL - 300;
  const { titlePt, titleLines } = calcTitleLayout(config.title, availableWidth, 40, 24);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: (config.metaLines || []).length,
    fixedHeight: 400,
  });
  const accentRight = { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 };
  const children = [];

  // 1. Top whitespace (dynamic)
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));

  // 2. English label with accent bottom border (LTR run, physically right-aligned)
  if (config.englishLabel) {
    children.push(new Paragraph({
      alignment: 2 /* right */,
      indent: { left: padL, right: padR }, spacing: { after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
      children: [new TextRun({ text: config.englishLabel.split("").join(" "), size: 17, color: P.accent, font: AR_FONT, characterSpacing: 30 })],
    }));
  }

  // 3. Main title — RTL, right-aligned
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      bidirectional: true,
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true, rightToLeft: true, color: P.cover.titleColor, font: AR_FONT })],
    }));
  }

  // 4. Subtitle
  if (config.subtitle) {
    children.push(new Paragraph({
      bidirectional: true, spacing: { after: 800 },
      children: [new TextRun({ text: config.subtitle, size: 26, rightToLeft: true, color: P.cover.subtitleColor, font: AR_FONT })],
    }));
  }

  // 5. Meta lines with right accent border
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      bidirectional: true,
      indent: { right: padR + 200, left: padL }, spacing: { after: 80 },
      border: { right: accentRight },
      children: [new TextRun({ text: line, size: 22, rightToLeft: true, color: P.cover.metaColor, font: AR_FONT })],
    }));
  }

  // 6. Bottom whitespace (dynamic)
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));

  // 7. Footer with top accent separator
  children.push(new Paragraph({
    bidirectional: true,
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerRight || "", size: 16, rightToLeft: true, color: P.cover.footerColor, font: AR_FONT }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerLeft || "", size: 16, color: P.cover.footerColor, font: AR_FONT }),
    ],
  }));

  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: P.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

/* ---------------- RTL body helpers ---------------- */
export function rtlPara(opts, runs) {
  return new Paragraph({
    bidirectional: true,
    alignment: opts.align ?? 3 /* justified */,
    spacing: { line: 312, before: opts.before ?? 0, after: opts.after ?? 120 },
    heading: opts.heading,
    keepNext: opts.keepNext,
    children: runs,
  });
}
export function ar(text, o = {}) {
  return new TextRun({ text, rightToLeft: true, font: AR_FONT, size: o.size ?? 24, bold: o.bold, color: o.color ?? SANAD.ink, italics: o.italics });
}
export function en(text, o = {}) {
  return new TextRun({ text, font: AR_FONT, size: o.size ?? 24, bold: o.bold, color: o.color ?? SANAD.ink, italics: o.italics });
}
export function body(text, o = {}) { return rtlPara({ ...o }, [ar(text, o)]); }
export function bullet(text, o = {}) {
  return new Paragraph({
    bidirectional: true, alignment: 3,
    spacing: { line: 312, after: 80 },
    numbering: o.ref ? undefined : undefined,
    bullet: { level: 0 },
    children: [ar(text, o)],
  });
}

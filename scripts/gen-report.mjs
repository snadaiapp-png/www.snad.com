// Assemble the SANAD consolidated delivery report (Arabic RTL, 3-section
// architecture: cover R1-RTL → front matter with TOC (Roman) → body (Arabic)).
import {
  Document, Packer, Paragraph, TextRun, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, SectionType, TableOfContents, PageBreak, BorderStyle,
} from "docx";
import fs from "fs";
import { SANAD, buildCoverR1RTL, ar, rtlPara } from "./report-helpers.mjs";
import { part1 } from "./report-part1.mjs";
import { part2 } from "./report-part2.mjs";

const AR_FONT = { ascii: "Arial", hAnsi: "Arial", cs: "Arial" };
const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1417, right: 1417 };

// Riyadh date at generation time
const dateAr = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "long", timeZone: "Asia/Riyadh" }).format(new Date());

const coverConfig = {
  title: "تقرير التنفيذ والأدلة — الموقع التجاري الذكي العام V2.0",
  subtitle: "سند للجميع... فرص أكبر، وتجارة أذكى",
  englishLabel: "SANAD INTELLIGENT COMMERCE PLATFORM",
  metaLines: [
    `التاريخ: ${dateAr} (بتوقيت الرياض)`,
    "حالة الحوكمة: G1=HOLD · PRODUCTION=NO-GO · PAYMENTS=OFF",
    "المستودع الرسمي: github.com/snadaiapp-png/SNAD",
    "SHA التسليم النهائي: 5f4a1f28dde323a50a52621b6401afab470aaca4",
    "بيئة التسليم: تطوير / مراجعة (Staging)",
  ],
  footerRight: "SANAD | سند — وثيقة تسليم",
  footerLeft: "لن يمنح هذا التسليم أي تفويض إنتاجي",
  palette: SANAD,
};

function pageFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { top: { style: BorderStyle.SINGLE, size: 2, color: SANAD.table.innerLine, space: 6 } },
      children: [
        new TextRun({ text: "SANAD | سند — صفحة ", size: 16, color: SANAD.soft, font: AR_FONT, rightToLeft: true }),
        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: SANAD.soft, font: AR_FONT }),
      ],
    })],
  });
}
function pageHeader() {
  return new Header({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { bottom: { style: BorderStyle.SINGLE, size: 2, color: SANAD.table.innerLine, space: 6 } },
      children: [new TextRun({ text: "SANAD — تقرير التنفيذ والأدلة V2.0 (بيئة تطوير — G1=HOLD)", size: 16, color: SANAD.soft, font: AR_FONT, rightToLeft: true })],
    })],
  });
}

const frontMatter = [
  new Paragraph({
    bidirectional: true, alignment: 1, spacing: { before: 300, after: 200 },
    children: [new TextRun({ text: "الملخص التنفيذي المختصر", bold: true, size: 30, rightToLeft: true, color: SANAD.primary, font: AR_FONT })],
  }),
  rtlPara({}, [ar("أُنجز بناء الموقع التجاري الذكي العام لسند (V2.0) كنسخة تطوير/مراجعة عاملة بالكامل: 30 مسارًا يعمل، متجر بـ 35 منتجًا، عروض قصوى بأسعار موثقة، تذاكر محمية بالهوية، CRM بأحد عشر مرحلة، مساعد مُسنَد لقاعدة المعرفة، لوحة إدارة بصلاحيات مشغل، وواجهة عربية RTL مع إنجليزية LTR — على هوية سند الرسمية من نظام التصميم المعتمد في المستودع.", { size: 24 })]),
  rtlPara({}, [ar("التزم البناء بقرار الحوكمة المعتمد حرفيًا: المدفوعات OFF والإنتاج NO-GO وG1=HOLD، مع وسم صريح لكل وظيفة غير منفذة أو غير مختبرة. تفصيل الأدلة في الفصول 10 إلى 14 من هذا التقرير.", { size: 24 })]),
  new Paragraph({
    bidirectional: true, alignment: 1, spacing: { before: 480, after: 360 },
    children: [new TextRun({ text: "المحتويات", bold: true, size: 32, rightToLeft: true, color: SANAD.primary, font: AR_FONT })],
  }),
  new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
  new Paragraph({
    spacing: { before: 200 },
    children: [new TextRun({ text: "ملاحظة: هذا الجدول مولد بالحقول البرمجية — بعد أي تعديل انقر عليه بزر الفأرة الأيمن واختر «تحديث الحقل» لتحديث أرقام الصفحات.", italics: true, size: 18, color: "888888", rightToLeft: true, font: AR_FONT })],
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

const doc = new Document({
  creator: "SANAD Delivery Team",
  title: "SANAD — تقرير التنفيذ والأدلة V2.0",
  styles: {
    default: {
      document: { run: { font: AR_FONT, size: 24 } },
    },
  },
  features: { updateFields: true },
  sections: [
    { // Section 1: Cover — margin 0, no header/footer
      properties: { page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: buildCoverR1RTL(coverConfig),
    },
    { // Section 2: Front matter — Roman numerals
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } },
      },
      footers: { default: pageFooter() },
      children: frontMatter,
    },
    { // Section 3: Body — Arabic numerals from 1
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: { default: pageHeader() },
      footers: { default: pageFooter() },
      children: [...part1, ...part2],
    },
  ],
});

const buffer = await Packer.toBuffer(doc);
fs.writeFileSync("/home/z/my-project/download/SANAD-تقرير-التنفيذ-والأدلة-V2.0.docx", buffer);
console.log("DOCX written:", buffer.length, "bytes");

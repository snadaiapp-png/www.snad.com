'use client';

/** Print / Save-as-PDF trigger for the printable quotation (§25). */
export default function PrintButton() {
  return (
    <button className="btn-primary btn-sm" onClick={() => window.print()}>
      طباعة / تحميل PDF
    </button>
  );
}

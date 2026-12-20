// SANAD AI — Lead interest scoring. Deterministic, explainable rules over real data.
// score = completeness(0..40) + source weight(0..25) + recency(0..25) + qualification bonus(0..10)

export type ScorableLead = {
  name: string;
  email?: string | null;
  phone?: string | null;
  source: string;
  status: string;
  lastTouch?: Date | null;
  createdAt: Date;
};

export const SOURCE_WEIGHT: Record<string, number> = {
  REFERRAL: 25,
  MARKETPLACE: 20,
  CAMPAIGN: 16,
  WEBSITE: 12,
  WALK_IN: 8,
};

export function completeness(lead: ScorableLead): number {
  let c = 10; // name always present
  if (lead.email) c += 12;
  if (lead.phone) c += 12;
  if (c > 34) c = 34;
  return c; // max 34 -> scaled below
}

export function recencyPoints(lastTouch: Date | null | undefined, createdAt: Date, now = new Date()): number {
  const ref = lastTouch ?? createdAt;
  const days = Math.max(0, (now.getTime() - ref.getTime()) / 86400000);
  if (days <= 3) return 25;
  if (days <= 7) return 20;
  if (days <= 14) return 14;
  if (days <= 30) return 8;
  return 3;
}

export function scoreLead(lead: ScorableLead, now = new Date()): number {
  const comp = Math.round((completeness(lead) / 34) * 40);
  const src = SOURCE_WEIGHT[lead.source] ?? 5;
  const rec = recencyPoints(lead.lastTouch, lead.createdAt, now);
  const bonus = lead.status === 'QUALIFIED' ? 10 : lead.status === 'CONTACTED' ? 5 : 0;
  const total = Math.min(100, comp + src + rec + bonus);
  return Math.max(0, total);
}

export function scoreExplanation(lead: ScorableLead, now = new Date()): string[] {
  const comp = Math.round((completeness(lead) / 34) * 40);
  const src = SOURCE_WEIGHT[lead.source] ?? 5;
  const rec = recencyPoints(lead.lastTouch, lead.createdAt, now);
  const bonus = lead.status === 'QUALIFIED' ? 10 : lead.status === 'CONTACTED' ? 5 : 0;
  return [
    `completeness:${comp}`,
    `source:${lead.source}:${src}`,
    `recency:${rec}`,
    `statusBonus:${bonus}`,
  ];
}

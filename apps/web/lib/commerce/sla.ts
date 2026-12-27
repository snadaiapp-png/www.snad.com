/**
 * V4.1 §3 — Ticket SLA policy + escalation decision (pure, unit-tested).
 *
 * Windows (business defaults, documented in the commercial report):
 *   first response: URGENT 2h, HIGH 8h, MEDIUM 24h, LOW 72h
 *   resolution:     URGENT 8h, HIGH 24h, MEDIUM 72h, LOW 168h
 * Escalation: an unresolved ticket (OPEN | PENDING) whose resolution window
 * has passed is escalated once — `escalatedAt` is persisted by the API layer;
 * RESOLVED/CLOSED tickets are never escalated.
 */
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export const SLA_FIRST_RESPONSE_HOURS: Record<TicketPriority, number> = {
  URGENT: 2, HIGH: 8, MEDIUM: 24, LOW: 72,
};
export const SLA_RESOLUTION_HOURS: Record<TicketPriority, number> = {
  URGENT: 8, HIGH: 24, MEDIUM: 72, LOW: 168,
};

export function slaDueDates(
  priority: TicketPriority,
  createdAt: Date = new Date(),
): { firstResponseDueAt: Date; resolveDueAt: Date } {
  return {
    firstResponseDueAt: new Date(createdAt.getTime() + SLA_FIRST_RESPONSE_HOURS[priority] * 3600_000),
    resolveDueAt: new Date(createdAt.getTime() + SLA_RESOLUTION_HOURS[priority] * 3600_000),
  };
}

export type SlaTicketShape = {
  status: string;
  priority: TicketPriority;
  createdAt: Date;
  firstResponseDueAt: Date | null;
  resolveDueAt: Date | null;
  escalatedAt: Date | null;
};

export function slaState(
  t: SlaTicketShape,
  now: Date = new Date(),
): { overdueFirstResponse: boolean; overdueResolution: boolean; escalated: boolean } {
  const open = t.status === 'OPEN' || t.status === 'PENDING';
  const overdueFirstResponse = Boolean(
    open && t.firstResponseDueAt && now > t.firstResponseDueAt,
  );
  const overdueResolution = Boolean(
    open && t.resolveDueAt && now > t.resolveDueAt,
  );
  const escalated = overdueResolution && !t.escalatedAt;
  return { overdueFirstResponse, overdueResolution, escalated };
}

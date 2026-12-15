// Billing rules: plan payments, tuition invoices and receipts. Like service.ts, every
// function takes the acting user and refuses what that user may not do.
import type { Db, Payment, TuitionInvoice, User } from "./types";
import { NotiError, parentChildIds } from "./service";
import { DAY_MS, PERIOD_DAYS, activeSubscription, planPriceKes } from "./plans";
import { invoiceSchema, planChoiceSchema } from "./validation";

const uid = () => crypto.randomUUID();
function deny(msg = "You do not have access to this record"): never {
  throw new NotiError(msg, "forbidden");
}
function audit(db: Db, actor: User, action: string, targetId: string, now: number): Db {
  return { ...db, audit: [...db.audit, { id: uid(), at: now, actorId: actor.id, action, targetId }] };
}
function firstIssue(r: { error: { issues: { message: string }[] } }) {
  return new NotiError(r.error.issues[0]?.message ?? "Invalid input", "invalid");
}

// ---------- Visibility ----------
function managesInvoice(db: Db, actor: User, inv: TuitionInvoice): boolean {
  if (actor.role === "admin") return inv.schoolId === actor.schoolId;
  if (actor.role === "teacher") return db.classes.some((c) => c.id === inv.classId && c.teacherId === actor.id);
  return false;
}
export function canViewInvoice(db: Db, actor: User, inv: TuitionInvoice): boolean {
  if (actor.role === "parent") return inv.status !== "cancelled" && parentChildIds(db, actor.id).includes(inv.studentId);
  if (actor.role === "student") return false; // fees are a matter for parents and the school
  return managesInvoice(db, actor, inv);
}
export function invoicesFor(db: Db, actor: User): TuitionInvoice[] {
  return db.invoices.filter((i) => canViewInvoice(db, actor, i)).sort((a, b) => b.createdAt - a.createdAt);
}
export function paymentsFor(db: Db, actor: User): Payment[] {
  return db.payments
    .filter((p) => {
      if (p.status !== "paid") return false;
      if (p.payerId === actor.id) return true;
      if (p.kind === "subscription") return (actor.role === "admin" || actor.role === "teacher") && p.schoolId === actor.schoolId;
      const inv = db.invoices.find((i) => i.id === p.invoiceId);
      return !!inv && managesInvoice(db, actor, inv);
    })
    .sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0));
}

// ---------- Tuition invoices ----------
export function issueInvoice(db: Db, actor: User, input: unknown, now = Date.now()): Db {
  if (actor.role !== "teacher" && actor.role !== "admin") deny("Only tutors and school owners can issue invoices");
  const r = invoiceSchema.safeParse(input);
  if (!r.success) throw firstIssue(r);
  const cls = db.classes.find((c) => c.id === r.data.classId);
  if (!cls) deny();
  if (actor.role === "teacher" ? cls.teacherId !== actor.id : cls.schoolId !== actor.schoolId)
    deny("You can only invoice learners in your own classes");
  if (!db.enrolments.some((e) => e.classId === cls.id && e.studentId === r.data.studentId)) deny("That learner is not in this class");
  const inv: TuitionInvoice = { id: uid(), schoolId: cls.schoolId, issuedBy: actor.id, status: "unpaid", createdAt: now, ...r.data };
  return audit({ ...db, invoices: [...db.invoices, inv] }, actor, "invoice.issued", inv.id, now);
}
function unpaidManaged(db: Db, actor: User, invoiceId: string): TuitionInvoice {
  const inv = db.invoices.find((i) => i.id === invoiceId);
  if (!inv || !managesInvoice(db, actor, inv)) deny();
  if (inv.status !== "unpaid") throw new NotiError("This invoice is already settled", "conflict");
  return inv;
}
export function cancelInvoice(db: Db, actor: User, invoiceId: string, now = Date.now()): Db {
  const inv = unpaidManaged(db, actor, invoiceId);
  return audit({ ...db, invoices: db.invoices.map((i) => (i.id === inv.id ? { ...i, status: "cancelled" as const } : i)) }, actor, "invoice.cancelled", inv.id, now);
}
/** For fees received in cash or by direct M-Pesa outside Noti. */
export function markInvoicePaid(db: Db, actor: User, invoiceId: string, now = Date.now()): Db {
  const inv = unpaidManaged(db, actor, invoiceId);
  return audit(
    { ...db, invoices: db.invoices.map((i) => (i.id === inv.id ? { ...i, status: "paid" as const, paidAt: now, paidMethod: "manual" as const } : i)) },
    actor, "invoice.marked_paid", inv.id, now,
  );
}

// ---------- Starting a payment ----------
function pending(actor: User, schoolId: string, rest: Pick<Payment, "kind" | "amountKes"> & Partial<Payment>, now: number): Payment {
  return { id: uid(), reference: `noti-${uid()}`, schoolId, payerId: actor.id, status: "pending", createdAt: now, ...rest };
}
export function startPlanPayment(db: Db, actor: User, input: unknown, now = Date.now()): { db: Db; payment: Payment } {
  if (actor.role !== "teacher" && actor.role !== "admin") deny("Only tutors and school owners can change the plan");
  const r = planChoiceSchema.safeParse(input);
  if (!r.success) throw firstIssue(r);
  const payment = pending(actor, actor.schoolId, { kind: "subscription", amountKes: planPriceKes(r.data.tier, r.data.cycle), ...r.data }, now);
  return { db: { ...db, payments: [...db.payments, payment] }, payment };
}
export function startTuitionPayment(db: Db, actor: User, invoiceId: string, now = Date.now()): { db: Db; payment: Payment } {
  if (actor.role !== "parent") deny("Only a linked parent can pay this invoice");
  const inv = db.invoices.find((i) => i.id === invoiceId);
  if (!inv || !canViewInvoice(db, actor, inv)) deny();
  if (inv.status !== "unpaid") throw new NotiError("This invoice is already paid", "conflict");
  const payment = pending(actor, inv.schoolId, { kind: "tuition", amountKes: inv.amountKes, invoiceId: inv.id }, now);
  return { db: { ...db, payments: [...db.payments, payment] }, payment };
}

// ---------- Confirming a payment ----------
export interface PaymentResult { paid: boolean; amountKes: number | null; channel?: string | undefined }

/**
 * Applies the payment provider's verdict. Nothing is unlocked unless the provider says the
 * money arrived and the amount matches what was billed. Safe to call twice for one reference.
 */
export function confirmPayment(db: Db, actor: User, reference: string, result: PaymentResult, now = Date.now()): Db {
  const p = db.payments.find((x) => x.reference === reference);
  if (!p || p.payerId !== actor.id) deny();
  if (p.status === "paid") return db;
  if (!result.paid) return { ...db, payments: db.payments.map((x) => (x.id === p.id ? { ...x, status: "failed" as const } : x)) };
  if (result.amountKes !== null && result.amountKes !== p.amountKes)
    throw new NotiError("The amount paid does not match the amount billed", "conflict");

  let next: Db = {
    ...db,
    payments: db.payments.map((x) => (x.id === p.id ? { ...x, status: "paid" as const, paidAt: now, channel: result.channel ?? "demo" } : x)),
  };
  if (p.kind === "subscription" && p.tier && p.cycle) {
    // Renewing the same plan early adds time to what is left; a different plan starts today.
    const current = activeSubscription(db, p.schoolId, now);
    const from = current && current.tier === p.tier ? current.expiresAt : now;
    const sub = { schoolId: p.schoolId, tier: p.tier, cycle: p.cycle, startedAt: now, expiresAt: from + PERIOD_DAYS[p.cycle] * DAY_MS };
    next = { ...next, subscriptions: [...next.subscriptions.filter((s) => s.schoolId !== p.schoolId), sub] };
    return audit(next, actor, "plan.paid", p.schoolId, now);
  }
  if (p.kind === "tuition" && p.invoiceId) {
    next = {
      ...next,
      invoices: next.invoices.map((i) =>
        i.id === p.invoiceId && i.status === "unpaid" ? { ...i, status: "paid" as const, paidAt: now, paidMethod: "online" as const, paymentId: p.id } : i,
      ),
    };
    return audit(next, actor, "invoice.paid", p.invoiceId, now);
  }
  return next;
}

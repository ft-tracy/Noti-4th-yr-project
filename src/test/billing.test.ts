// Pricing, plan limits and payment rules.
import { beforeEach, describe, expect, it } from "vitest";
import type { Db, User } from "@/lib/noti/types";
import { makeSeed } from "@/lib/noti/seed";
import { addTeacher } from "@/lib/noti/auth";
import { createSlot, enrolStudent, issueLinkCode, NotiError } from "@/lib/noti/service";
import { cancelInvoice, confirmPayment, invoicesFor, issueInvoice, markInvoicePaid, startPlanPayment, startTuitionPayment } from "@/lib/noti/billing";
import { DAY_MS, activePlan, planPriceKes } from "@/lib/noti/plans";

let db: Db;
const u = (id: string) => db.users.find((x) => x.id === id) as User;
const forbidden = (fn: () => unknown) => expect(fn).toThrow(NotiError);
const NOW = Date.now();
const clone = (id: string, newId: string): User => ({ ...u(id), id: newId, email: `${newId}@noti.test` });
/** The demo school with its paid plan removed, i.e. on the free Starter plan. */
const onStarter = (): Db => ({ ...db, subscriptions: [] });

beforeEach(async () => { db = await makeSeed(NOW); });

describe("Pricing", () => {
  it("PAY-01 plan prices match the agreed price list", () => {
    expect(planPriceKes("starter", "monthly")).toBe(0);
    expect(planPriceKes("tutor", "monthly")).toBe(800);
    expect(planPriceKes("tutor", "termly")).toBe(2000);
    expect(planPriceKes("school", "monthly")).toBe(4500);
    expect(planPriceKes("school", "termly")).toBe(11500);
  });
});

describe("Plan limits", () => {
  it("PAY-02 Starter allows 5 students and refuses the 6th", () => {
    let d: Db = { ...onStarter(), users: [...db.users, clone("u-s1", "x1"), clone("u-s1", "x2"), clone("u-s1", "x3")] };
    d = enrolStudent(d, u("u-t1"), "c-piano", "x1@noti.test", NOW); // 4th
    d = enrolStudent(d, u("u-t1"), "c-piano", "x2@noti.test", NOW); // 5th
    forbidden(() => enrolStudent(d, u("u-t1"), "c-piano", "x3@noti.test", NOW));
  });
  it("PAY-03 Starter has no parent linking or scheduling", () => {
    forbidden(() => issueLinkCode(onStarter(), u("u-t1"), "u-s3", NOW));
    forbidden(() => createSlot(onStarter(), u("u-t1"), { classId: "c-piano", start: NOW + 20 * DAY_MS, durationMin: 30 }, NOW));
  });
  it("PAY-04 Starter and Tutor allow one tutor only", async () => {
    await expect(addTeacher(onStarter(), u("u-admin"), { name: "New Tutor", email: "new@noti.test", password: "NotiDemo2026" })).rejects.toThrow(NotiError);
  });
  it("PAY-05 a plan that is not renewed falls back to Starter", () => {
    expect(activePlan(db, "school-1", NOW).tier).toBe("school");
    expect(activePlan(db, "school-1", NOW + 61 * DAY_MS).tier).toBe("starter");
  });
});

describe("Plan payments", () => {
  it("PAY-06 a confirmed payment unlocks the plan for one month or one term", () => {
    const m = startPlanPayment(onStarter(), u("u-t1"), { tier: "tutor", cycle: "monthly" }, NOW);
    expect(m.payment.amountKes).toBe(800);
    const paid = confirmPayment(m.db, u("u-t1"), m.payment.reference, { paid: true, amountKes: 800 }, NOW);
    expect(paid.subscriptions[0]).toMatchObject({ tier: "tutor", expiresAt: NOW + 30 * DAY_MS });
    const t = startPlanPayment(onStarter(), u("u-admin"), { tier: "school", cycle: "termly" }, NOW);
    const term = confirmPayment(t.db, u("u-admin"), t.payment.reference, { paid: true, amountKes: 11500 }, NOW);
    expect(term.subscriptions[0]).toMatchObject({ tier: "school", expiresAt: NOW + 90 * DAY_MS });
  });
  it("PAY-07 nothing is unlocked when the payment failed or the amount is wrong", () => {
    const s = startPlanPayment(onStarter(), u("u-t1"), { tier: "school", cycle: "monthly" }, NOW);
    expect(confirmPayment(s.db, u("u-t1"), s.payment.reference, { paid: false, amountKes: null }, NOW).subscriptions).toEqual([]);
    forbidden(() => confirmPayment(s.db, u("u-t1"), s.payment.reference, { paid: true, amountKes: 800 }, NOW));
  });
  it("PAY-08 students and parents cannot buy a plan, and nobody can confirm another person's payment", () => {
    forbidden(() => startPlanPayment(db, u("u-s1"), { tier: "tutor", cycle: "monthly" }, NOW));
    forbidden(() => startPlanPayment(db, u("u-p1"), { tier: "tutor", cycle: "monthly" }, NOW));
    const s = startPlanPayment(onStarter(), u("u-t1"), { tier: "tutor", cycle: "monthly" }, NOW);
    forbidden(() => confirmPayment(s.db, u("u-t2"), s.payment.reference, { paid: true, amountKes: 800 }, NOW));
  });
});

describe("Tuition invoices", () => {
  it("PAY-09 a tutor can only bill learners in their own class", () => {
    const inv = { classId: "c-piano", studentId: "u-s3", description: "Term 2 piano", amountKes: 18000, dueDate: "2027-01-31" };
    expect(issueInvoice(db, u("u-t1"), inv, NOW).invoices).toHaveLength(3);
    forbidden(() => issueInvoice(db, u("u-t2"), inv, NOW));
    forbidden(() => issueInvoice(db, u("u-t1"), { ...inv, studentId: "u-s2" }, NOW));
    forbidden(() => issueInvoice(db, u("u-t1"), { ...inv, amountKes: 0 }, NOW));
    forbidden(() => issueInvoice(db, u("u-p1"), inv, NOW));
  });
  it("PAY-10 only the linked parent sees and pays a child's invoice", () => {
    const stranger = clone("u-p1", "p2");
    const d: Db = { ...db, users: [...db.users, stranger] };
    expect(invoicesFor(d, stranger)).toEqual([]);
    expect(invoicesFor(d, u("u-s1"))).toEqual([]);
    forbidden(() => startTuitionPayment(d, stranger, "inv1", NOW));
    const s = startTuitionPayment(d, u("u-p1"), "inv1", NOW);
    expect(s.payment.amountKes).toBe(18000);
    const paid = confirmPayment(s.db, u("u-p1"), s.payment.reference, { paid: true, amountKes: 18000, channel: "mobile_money" }, NOW);
    expect(paid.invoices.find((i) => i.id === "inv1")).toMatchObject({ status: "paid", paidMethod: "online", paymentId: s.payment.id });
    expect(paid.audit.at(-1)).toMatchObject({ action: "invoice.paid", targetId: "inv1" });
    // Confirming the same reference again changes nothing.
    expect(confirmPayment(paid, u("u-p1"), s.payment.reference, { paid: true, amountKes: 18000 }, NOW)).toBe(paid);
  });
  it("PAY-11 a settled invoice cannot be paid, cancelled or marked paid again", () => {
    forbidden(() => startTuitionPayment(db, u("u-p1"), "inv2", NOW));
    forbidden(() => cancelInvoice(db, u("u-t2"), "inv2", NOW));
    const d = markInvoicePaid(db, u("u-t1"), "inv1", NOW);
    expect(d.invoices.find((i) => i.id === "inv1")).toMatchObject({ status: "paid", paidMethod: "manual" });
    forbidden(() => markInvoicePaid(d, u("u-t1"), "inv1", NOW));
    forbidden(() => markInvoicePaid(db, u("u-t2"), "inv1", NOW));
  });
});

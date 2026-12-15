import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { format } from "date-fns";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Empty, PageTitle, RoleGate, Section } from "@/components/app/shared";
import { useCheckout } from "@/components/app/checkout";
import { cancelInvoice, invoicesFor, issueInvoice, markInvoicePaid, paymentsFor, startPlanPayment } from "@/lib/noti/billing";
import { PLANS, PLAN_ORDER, activePlan, activeSubscription, formatKes, planPriceKes, schoolUsage } from "@/lib/noti/plans";
import { useNoti } from "@/lib/noti/store";
import type { BillingCycle } from "@/lib/noti/types";

export const Route = createFileRoute("/dashboard/billing")({
  head: () => ({ meta: [{ title: "Billing — Noti" }, { name: "robots", content: "noindex" }] }),
  component: BillingGate,
});

function BillingGate() {
  const { user } = useNoti();
  if (!user) return null;
  // Students and parents get the usual "Access denied" screen.
  return <RoleGate role={user.role === "admin" ? "admin" : "teacher"}><Billing /></RoleGate>;
}

function Billing() {
  const { db, user } = useNoti();
  if (!db || !user) return null;
  const now = Date.now();
  const plan = activePlan(db, user.schoolId, now);
  const sub = activeSubscription(db, user.schoolId, now);
  const usage = schoolUsage(db, user.schoolId);
  const limit = (n: number) => (Number.isFinite(n) ? String(n) : "unlimited");
  return (
    <>
      <PageTitle title="Billing" subtitle="Your Noti plan, tuition invoices and receipts." />
      <div className="space-y-6">
        <Section title="Current plan" action={<Badge>{plan.name}</Badge>}>
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div><p className="text-muted-foreground">Renews</p><p className="font-medium">{sub ? `Paid until ${format(sub.expiresAt, "d MMM yyyy")}` : "Free, no renewal"}</p></div>
            <div><p className="text-muted-foreground">Students</p><p className="font-medium">{usage.students} of {limit(plan.maxStudents)}</p></div>
            <div><p className="text-muted-foreground">Tutors</p><p className="font-medium">{usage.tutors} of {limit(plan.maxTutors)}</p></div>
          </div>
        </Section>
        <PlanPicker />
        <InvoicePanel />
        <ReceiptsPanel />
      </div>
    </>
  );
}

function PlanPicker() {
  const { db, user } = useNoti();
  const { busy, checkout } = useCheckout();
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  if (!db || !user) return null;
  const current = activePlan(db, user.schoolId, Date.now()).tier;
  return (
    <section aria-labelledby="plans-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plans-heading" className="font-display text-2xl">Plans</h2>
        <Tabs value={cycle} onValueChange={(v) => setCycle(v === "termly" ? "termly" : "monthly")}>
          <TabsList>
            <TabsTrigger value="monthly">Monthly</TabsTrigger>
            <TabsTrigger value="termly">Per term (3 months)</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {PLAN_ORDER.map((tier) => {
          const p = PLANS[tier];
          const price = planPriceKes(tier, cycle);
          const isCurrent = tier === current;
          return (
            <article key={tier} className={`rounded-2xl border p-5 flex flex-col bg-card ${isCurrent ? "border-primary" : "border-border"}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-2xl">{p.name}</h3>
                {isCurrent && <Badge variant="secondary">Current</Badge>}
              </div>
              <p className="text-sm text-muted-foreground mt-1">{p.tagline}</p>
              <p className="mt-4"><span className="font-display text-3xl">{price === 0 ? "Free" : formatKes(price)}</span>{price > 0 && <span className="text-sm text-muted-foreground"> / {cycle === "termly" ? "term" : "month"}</span>}</p>
              <ul className="mt-4 space-y-2 text-sm flex-1">
                {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden />{f}</li>)}
              </ul>
              {tier !== "starter" && (
                <Button className="mt-5" variant={isCurrent ? "outline" : "default"} disabled={busy} onClick={() => checkout((d, u) => startPlanPayment(d, u, { tier, cycle }))}>
                  {isCurrent ? `Renew ${p.name}` : `Choose ${p.name}`}
                </Button>
              )}
            </article>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">Pay by M-Pesa or card. Each payment covers one month or one term; nothing is charged automatically, and a plan that is not renewed returns to Starter.</p>
    </section>
  );
}

const inTwoWeeks = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

function InvoicePanel() {
  const { db, user, run } = useNoti();
  const [form, setForm] = useState({ classId: "", studentId: "", description: "", amount: "", dueDate: inTwoWeeks() });
  if (!db || !user) return null;
  const classes = db.classes.filter((c) => (user.role === "admin" ? c.schoolId === user.schoolId : c.teacherId === user.id));
  const cls = classes.find((c) => c.id === form.classId);
  const learners = cls ? db.users.filter((u) => db.enrolments.some((e) => e.classId === cls.id && e.studentId === u.id)) : [];
  const invoices = invoicesFor(db, user);
  const name = (id: string) => db.users.find((u) => u.id === id)?.name ?? "Unknown";
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
      <Section title="Bill tuition fees">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const ok = run((d, u) => issueInvoice(d, u, { classId: form.classId, studentId: form.studentId, description: form.description, amountKes: Number(form.amount), dueDate: form.dueDate }), "Invoice sent to the parent");
          if (ok) setForm({ ...form, studentId: "", description: "" });
        }}>
          <div>
            <Label htmlFor="inv-class" className="mb-1.5 block">Class</Label>
            <Select value={form.classId} onValueChange={(v) => { const c = classes.find((x) => x.id === v); setForm({ ...form, classId: v, studentId: "", amount: c ? String(c.termFeeKes) : form.amount }); }}>
              <SelectTrigger id="inv-class"><SelectValue placeholder="Choose a class" /></SelectTrigger>
              <SelectContent>{classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="inv-learner" className="mb-1.5 block">Learner</Label>
            <Select value={form.studentId} onValueChange={(v) => setForm({ ...form, studentId: v })} disabled={!cls}>
              <SelectTrigger id="inv-learner"><SelectValue placeholder="Choose a learner" /></SelectTrigger>
              <SelectContent>{learners.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="inv-desc" className="mb-1.5 block">What it is for</Label>
            <Input id="inv-desc" placeholder="Term 2 piano tuition" maxLength={120} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="inv-amount" className="mb-1.5 block">Amount (KES)</Label>
              <Input id="inv-amount" type="number" inputMode="numeric" min={1} step={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="inv-due" className="mb-1.5 block">Due date</Label>
              <Input id="inv-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={!form.classId || !form.studentId}>Send invoice</Button>
        </form>
      </Section>
      <Section title="Tuition invoices">
        {invoices.length === 0 ? <Empty>No invoices yet.</Empty> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Learner</TableHead><TableHead>For</TableHead><TableHead>Amount</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{invoices.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="font-medium">{name(inv.studentId)}</TableCell>
                  <TableCell className="text-muted-foreground">{inv.description}<span className="block text-xs">Due {format(new Date(inv.dueDate), "d MMM yyyy")}</span></TableCell>
                  <TableCell className="whitespace-nowrap">{formatKes(inv.amountKes)}</TableCell>
                  <TableCell>
                    {inv.status === "paid" ? <Badge>{inv.paidMethod === "manual" ? "Paid (recorded)" : "Paid online"}</Badge>
                      : inv.status === "cancelled" ? <Badge variant="outline">Cancelled</Badge>
                      : <Badge variant="secondary">Unpaid</Badge>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {inv.status === "unpaid" && (
                      <>
                        <Button size="sm" variant="ghost" aria-label={`Mark ${inv.description} for ${name(inv.studentId)} as paid`} onClick={() => run((d, u) => markInvoicePaid(d, u, inv.id), "Marked as paid")}>Mark paid</Button>
                        <Button size="sm" variant="ghost" aria-label={`Cancel ${inv.description} for ${name(inv.studentId)}`} onClick={() => run((d, u) => cancelInvoice(d, u, inv.id), "Invoice cancelled")}>Cancel</Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </Section>
    </div>
  );
}

function ReceiptsPanel() {
  const { db, user } = useNoti();
  if (!db || !user) return null;
  const payments = paymentsFor(db, user);
  const describe = (p: (typeof payments)[number]) =>
    p.kind === "subscription" && p.tier
      ? `${PLANS[p.tier].name} plan (${p.cycle === "termly" ? "term" : "month"})`
      : db.invoices.find((i) => i.id === p.invoiceId)?.description ?? "Tuition fees";
  return (
    <Section title="Receipts">
      {payments.length === 0 ? <Empty>No payments yet.</Empty> : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>For</TableHead><TableHead>Paid by</TableHead><TableHead>Amount</TableHead><TableHead>Reference</TableHead></TableRow></TableHeader>
            <TableBody>{payments.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="whitespace-nowrap">{p.paidAt ? format(p.paidAt, "d MMM yyyy") : ""}</TableCell>
                <TableCell>{describe(p)}</TableCell>
                <TableCell>{db.users.find((u) => u.id === p.payerId)?.name ?? "Unknown"}</TableCell>
                <TableCell className="whitespace-nowrap">{formatKes(p.amountKes)}</TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">{p.reference}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
    </Section>
  );
}

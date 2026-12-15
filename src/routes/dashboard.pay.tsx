import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { CheckCircle2, FlaskConical, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/app/shared";
import { verifyCheckout } from "@/lib/payments.functions";
import { confirmPayment } from "@/lib/noti/billing";
import { PLANS, formatKes } from "@/lib/noti/plans";
import { dashboardPathFor, useNoti } from "@/lib/noti/store";

export const Route = createFileRoute("/dashboard/pay")({
  validateSearch: (s: Record<string, unknown>): { reference?: string; demo?: boolean } => {
    const ref = s["reference"] ?? s["trxref"];
    const demo = s["demo"];
    return {
      ...(typeof ref === "string" ? { reference: ref } : {}),
      ...(demo === true || demo === "true" || demo === 1 ? { demo: true } : {}),
    };
  },
  component: PayReturn,
});

function PayReturn() {
  const { reference, demo } = Route.useSearch();
  const { db, user, run } = useNoti();
  const verify = useServerFn(verifyCheckout);
  const [phase, setPhase] = useState<"idle" | "checking" | "error">("idle");
  const [message, setMessage] = useState("");
  const started = useRef(false);

  const payment = db && user && reference ? db.payments.find((p) => p.reference === reference && p.payerId === user.id) : undefined;

  async function check() {
    if (!reference) return;
    setPhase("checking");
    try {
      const res = await verify({ data: { reference } });
      if (res.mode === "error") { setMessage(res.message); setPhase("error"); return; }
      run((d, u) => confirmPayment(d, u, reference, { paid: res.paid, amountKes: res.amountKes, channel: res.channel }));
      setPhase("idle");
    } catch (e) {
      console.error(e);
      setMessage("We could not confirm this payment yet. Please try again shortly.");
      setPhase("error");
    }
  }

  // Coming back from the payment page: confirm once, straight away.
  const pendingId = payment?.status === "pending" ? payment.id : undefined;
  useEffect(() => {
    if (!pendingId || demo || started.current) return;
    started.current = true;
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingId, demo]);

  if (!db || !user) return null;
  const home = <Button asChild variant="outline"><Link to={dashboardPathFor(user.role)}>Back to dashboard</Link></Button>;

  if (!payment) {
    return (
      <div className="max-w-md mx-auto">
        <Section title="Payment not found">
          <p className="text-sm text-muted-foreground mb-4">We could not match this payment to your account on this device. If money left your account, share the reference from your M-Pesa or bank message with the school.</p>
          {home}
        </Section>
      </div>
    );
  }

  const invoice = db.invoices.find((i) => i.id === payment.invoiceId);
  const what = payment.kind === "subscription" && payment.tier
    ? `${PLANS[payment.tier].name} plan, ${payment.cycle === "termly" ? "one term" : "one month"}`
    : invoice?.description ?? "Tuition fees";
  const rows: [string, string][] = [
    ["For", what],
    ["Amount", formatKes(payment.amountKes)],
    ["Reference", payment.reference],
  ];

  return (
    <div className="max-w-md mx-auto space-y-4">
      {payment.status === "paid" ? (
        <Section title="Payment received">
          <CheckCircle2 className="w-10 h-10 text-primary mb-3" aria-hidden />
          <p className="text-sm text-muted-foreground mb-4">Thank you. This is your receipt{payment.paidAt ? `, dated ${format(payment.paidAt, "d MMM yyyy, HH:mm")}` : ""}.</p>
          <Details rows={[...rows, ["Paid by", payment.channel === "demo" ? "Demo payment" : (payment.channel ?? "Online").replace("_", " ")]]} />
          <div className="mt-4">{home}</div>
        </Section>
      ) : payment.status === "failed" ? (
        <Section title="Payment not completed">
          <XCircle className="w-10 h-10 text-destructive mb-3" aria-hidden />
          <p className="text-sm text-muted-foreground mb-4">No money was taken. You can go back and try again.</p>
          {home}
        </Section>
      ) : demo ? (
        <Section title="Demo checkout">
          <FlaskConical className="w-10 h-10 text-primary mb-3" aria-hidden />
          <p className="text-sm text-muted-foreground mb-4">Payments are in demo mode, so no money will move. On the live site this step is the M-Pesa or card payment page.</p>
          <Details rows={rows} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={phase === "checking"} onClick={() => void check()}>{phase === "checking" ? "Confirming…" : "Simulate a successful payment"}</Button>
            {home}
          </div>
          {phase === "error" && <p role="alert" className="text-sm text-destructive mt-3">{message}</p>}
        </Section>
      ) : (
        <Section title="Confirming your payment">
          {phase === "error" ? (
            <>
              <p role="alert" className="text-sm text-destructive mb-4">{message}</p>
              <div className="flex flex-wrap gap-2"><Button onClick={() => void check()}>Check again</Button>{home}</div>
            </>
          ) : <p role="status" className="text-sm text-muted-foreground">One moment while we confirm with the payment service…</p>}
        </Section>
      )}
    </div>
  );
}

function Details({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 p-3">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-medium break-all">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { startCheckout } from "@/lib/payments.functions";
import type { Db, Payment, User } from "@/lib/noti/types";
import { useNoti } from "@/lib/noti/store";

/** Records the bill, then sends the payer to the payment page (or the demo stand-in). */
export function useCheckout() {
  const { run, user } = useNoti();
  const start = useServerFn(startCheckout);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function checkout(begin: (db: Db, user: User) => { db: Db; payment: Payment }) {
    const box: { payment?: Payment } = {};
    const ok = run((d, u) => {
      const r = begin(d, u);
      box.payment = r.payment;
      return r.db;
    });
    const p = box.payment;
    if (!ok || !p || !user) return;
    setBusy(true);
    try {
      const res = await start({
        data:
          p.kind === "subscription" && p.tier && p.cycle
            ? { kind: "subscription", reference: p.reference, email: user.email, tier: p.tier, cycle: p.cycle }
            : { kind: "tuition", reference: p.reference, email: user.email, invoiceId: p.invoiceId ?? "-", amountKes: p.amountKes },
      });
      if (res.mode === "live") window.location.assign(res.url);
      else if (res.mode === "demo") await navigate({ to: "/dashboard/pay", search: { reference: p.reference, demo: true } });
      else toast.error(res.message);
    } catch (e) {
      console.error(e);
      toast.error("We could not start the payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return { busy, checkout };
}

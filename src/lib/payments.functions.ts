// Server side of checkout. The secret key never leaves the server; the browser only
// receives a link to Paystack's hosted payment page and, afterwards, the verdict.
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { planPriceKes } from "./noti/plans";
import { paystackKey, paystackRequest } from "./paystack.server";

const reference = z.string().regex(/^noti-[a-z0-9-]{8,60}$/);
const email = z.string().trim().toLowerCase().email().max(255);

const startSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("subscription"), reference, email, tier: z.enum(["tutor", "school"]), cycle: z.enum(["monthly", "termly"]) }),
  z.object({ kind: z.literal("tuition"), reference, email, invoiceId: z.string().min(1).max(80), amountKes: z.number().int().min(1).max(1_000_000) }),
]);

export type StartCheckoutResult =
  | { mode: "live"; url: string }
  | { mode: "demo" }
  | { mode: "error"; message: string };

/** Where Paystack sends the payer back to: APP_URL when set, otherwise the site the request came from. */
function siteOrigin(): string | null {
  for (const candidate of [process.env["APP_URL"], getRequestHeader("origin")]) {
    if (candidate && URL.canParse(candidate)) {
      const u = new URL(candidate);
      if (u.protocol === "https:" || u.hostname === "localhost") return u.origin;
    }
  }
  return null;
}

export const startCheckout = createServerFn({ method: "POST" })
  .inputValidator((d) => startSchema.parse(d))
  .handler(async ({ data }): Promise<StartCheckoutResult> => {
    const key = paystackKey();
    if (!key) return { mode: "demo" };
    const origin = siteOrigin();
    if (!origin) return { mode: "error", message: "Set APP_URL to this site's address to take payments." };
    // Plan prices come from the server's own price list, never from the browser.
    const amountKes = data.kind === "subscription" ? planPriceKes(data.tier, data.cycle) : data.amountKes;
    const reply = await paystackRequest(key, "transaction/initialize", {
      email: data.email,
      amount: amountKes * 100, // Paystack counts in cents
      currency: "KES",
      reference: data.reference,
      callback_url: `${origin}/dashboard/pay`,
      metadata: data.kind === "subscription" ? { kind: data.kind, tier: data.tier, cycle: data.cycle } : { kind: data.kind, invoice_id: data.invoiceId },
    });
    if (!reply.ok) return { mode: "error", message: "We could not start the payment. Please try again." };
    const url = reply.data["authorization_url"];
    if (typeof url !== "string" || !url.startsWith("https://")) return { mode: "error", message: "We could not start the payment. Please try again." };
    return { mode: "live", url };
  });

export type VerifyCheckoutResult =
  | { mode: "live" | "demo"; paid: boolean; amountKes: number | null; channel: string }
  | { mode: "error"; message: string };

export const verifyCheckout = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ reference }).parse(d))
  .handler(async ({ data }): Promise<VerifyCheckoutResult> => {
    const key = paystackKey();
    if (!key) return { mode: "demo", paid: true, amountKes: null, channel: "demo" };
    const reply = await paystackRequest(key, `transaction/verify/${encodeURIComponent(data.reference)}`);
    if (!reply.ok) return { mode: "error", message: "We could not confirm this payment yet. Please try again shortly." };
    const amount = reply.data["amount"];
    const channel = reply.data["channel"];
    return {
      mode: "live",
      paid: reply.data["status"] === "success" && reply.data["currency"] === "KES" && typeof amount === "number",
      amountKes: typeof amount === "number" ? amount / 100 : null,
      channel: typeof channel === "string" ? channel : "online",
    };
  });

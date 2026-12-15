// Thin Paystack client. Talks to api.paystack.co directly with the business's own secret
// key, read from the PAYSTACK_SECRET_KEY environment variable on whatever host runs Noti.
const API = "https://api.paystack.co";

export function paystackKey(): string | null {
  const key = process.env["PAYSTACK_SECRET_KEY"];
  return key && key.trim() ? key.trim() : null;
}

export type PaystackReply = { ok: true; data: Record<string, unknown> } | { ok: false; message: string };

export async function paystackRequest(key: string, path: string, body?: unknown): Promise<PaystackReply> {
  try {
    const res = await fetch(`${API}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: Record<string, unknown> } | null;
    if (!res.ok || !payload?.status || !payload.data) {
      console.error(`Paystack ${path} failed [${res.status}]: ${payload?.message ?? "no response body"}`);
      return { ok: false, message: payload?.message ?? "The payment service did not respond" };
    }
    return { ok: true, data: payload.data };
  } catch (e) {
    console.error(`Paystack ${path} unreachable`, e);
    return { ok: false, message: "The payment service could not be reached" };
  }
}

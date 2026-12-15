<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- The landing page lives in src/components/landing, one file per section, composed in src/routes/index.tsx — mirrors the original Noti source layout.
- Domain logic lives in src/lib/noti (types, Zod validation, service rules, auth); UI only calls service functions through useNoti().run — keeps rules testable and the storage layer swappable.
- Every service function takes the acting user and enforces role/relationship access itself, mirroring future RLS policies — tests in src/test/security.test.ts must keep passing.
- Data is browser-only (localStorage) until a server database is chosen; no platform-specific SDKs or branding in code or UI so the project can be hosted independently.
- Payments call Paystack's REST API directly from server code (src/lib/paystack.server.ts) using the PAYSTACK_SECRET_KEY env var, never a hosted connector or gateway — the app must keep taking payments on any host.
- Prices and plan limits live only in src/lib/noti/plans.ts; the server computes plan amounts from it and billing.ts unlocks nothing until the provider's verified amount matches — the browser is never trusted for a price.

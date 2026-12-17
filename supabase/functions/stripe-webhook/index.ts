// Supabase Edge Function: stripe-webhook
// Stripe calls this after a payment. It checks Stripe's signature, then
// marks the paying account as premium. Needs two secrets in Supabase:
//   STRIPE_SECRET_KEY      (sk_test_... or sk_live_...)
//   STRIPE_WEBHOOK_SECRET  (whsec_...)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// Turn OFF "Verify JWT" for this function: Stripe has no Supabase login.

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.47.10";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const crypto = Stripe.createSubtleCryptoProvider();
const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await req.text(),
      req.headers.get("stripe-signature") ?? "",
      Deno.env.get("STRIPE_WEBHOOK_SECRET")!,
      undefined,
      crypto,
    );
  } catch (err) {
    console.error("bad signature", err);
    return new Response("invalid signature", { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded") {
      const s = event.data.object as Stripe.Checkout.Session;
      const userId = s.client_reference_id ?? "";
      const paid = s.payment_status === "paid" || s.payment_status === "no_payment_required";
      if (!UUID.test(userId)) {
        console.warn("checkout without a Drift user id", s.id);
      } else if (paid) {
        const { error } = await db.from("profiles").update({
          is_premium: true,
          premium_since: new Date().toISOString(),
          stripe_customer_id: typeof s.customer === "string" ? s.customer : null,
          stripe_payment_intent: typeof s.payment_intent === "string" ? s.payment_intent : null,
        }).eq("id", userId);
        if (error) throw error;
        console.log("premium unlocked", userId);
      }
    }

    // Only matters if you sell a monthly subscription instead of a one-off.
    if (event.type === "customer.subscription.deleted") {
      const sub = event.data.object as Stripe.Subscription;
      const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const { error } = await db.from("profiles").update({ is_premium: false })
        .eq("stripe_customer_id", customer);
      if (error) throw error;
    }

    // Refunds remove access again.
    if (event.type === "charge.refunded") {
      const ch = event.data.object as Stripe.Charge;
      const pi = typeof ch.payment_intent === "string" ? ch.payment_intent : null;
      if (ch.refunded && pi) {
        const { error } = await db.from("profiles").update({ is_premium: false })
          .eq("stripe_payment_intent", pi);
        if (error) throw error;
      }
    }
  } catch (err) {
    console.error("update failed", err);
    return new Response("update failed", { status: 500 }); // Stripe will retry
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { "Content-Type": "application/json" },
  });
});

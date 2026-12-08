const Stripe = require("stripe");
const { createClient } = require("@supabase/supabase-js");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  const sig = event.headers["stripe-signature"];
  let stripeEvent;

  try {
    stripeEvent = stripe.webhooks.constructEvent(
      event.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    return { statusCode: 400, body: `Webhook Error: ${err.message}` };
  }

  try {
    switch (stripeEvent.type) {
      case "checkout.session.completed": {
        const session = stripeEvent.data.object;
        const email = (
          session.client_reference_id ||
          session.metadata?.teacher_email ||
          session.customer_details?.email ||
          ""
        )
          .trim()
          .toLowerCase();

if (email) {
          await supabase.from("users").upsert(
            {
              email,
              tier: "pro",
              stripe_customer_id: session.customer,
            },
            { onConflict: "email" }
          );
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = stripeEvent.data.object;
        const isActive = ["active", "trialing"].includes(sub.status);
        const newTier = isActive ? "pro" : "free";

        await supabase
          .from("users")
          .update({ tier: newTier })
          .eq("stripe_customer_id", sub.customer);

        // If subscription belongs to a district license, extend expires_at
        if (isActive && sub.metadata?.licensed_domain && sub.current_period_end) {
          const expiresIso = new Date(sub.current_period_end * 1000).toISOString();
          await supabase
            .from("licensed_domains")
            .update({ expires_at: expiresIso })
            .eq("domain", sub.metadata.licensed_domain.toLowerCase());
        }
        break;
      }
    }

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (err) {
    console.error("Webhook handler error:", err);
    return { statusCode: 500, body: err.message };
  }
};
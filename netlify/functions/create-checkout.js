const Stripe = require("stripe");
const { createClient } = require("@supabase/supabase-js");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const email = (body.email || "").trim().toLowerCase();
    const interval = body.interval === "annual" ? "annual" : "monthly";

    if (!email || !email.includes("@")) {
      return { statusCode: 400, body: JSON.stringify({ error: "Valid email required" }) };
    }

    const { data: user } = await supabase
      .from("users")
      .select("*")
      .eq("email", email)
      .maybeSingle();

    const baseUrl = process.env.APP_BASE_URL || "https://illivar.com";

    // If user already has a Stripe customer ID and is Pro, open Customer Portal
    if (user && user.tier === "pro" && user.stripe_customer_id) {
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: user.stripe_customer_id,
        return_url: `${baseUrl}/ai-profile-creator/`,
      });

      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: portalSession.url, mode: "portal" }),
      };
    }

    const priceId =
      interval === "annual"
        ? process.env.STRIPE_ANNUAL_PRICE_ID || process.env.STRIPE_PRICE_ID
        : process.env.STRIPE_PRICE_ID;

    if (!priceId) {
      return {
        statusCode: 500,
        body: JSON.stringify({ error: `Stripe price ID not configured for ${interval} plan.` }),
      };
    }

    const sessionParams = {
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: email,
      metadata: { teacher_email: email, billing_interval: interval },
      success_url: `${baseUrl}/ai-profile-creator/?upgraded=true`,
      cancel_url: `${baseUrl}/ai-profile-creator/`,
    };

    if (user && user.stripe_customer_id) {
      sessionParams.customer = user.stripe_customer_id;
    } else {
      sessionParams.customer_email = email;
    }

    const checkoutSession = await stripe.checkout.sessions.create(sessionParams);

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: checkoutSession.url, mode: "checkout" }),
    };
  } catch (err) {
    console.error("create-checkout error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
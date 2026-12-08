const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const FREE_MONTHLY_LIMIT = 30;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const email = (body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return { statusCode: 400, body: JSON.stringify({ error: "Valid email required" }) };
    }

    const domain = email.split("@")[1];

    // 1. Check school/district domain license
    const { data: domainRow } = await supabase
      .from("licensed_domains")
      .select("*")
      .eq("domain", domain)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (domainRow) {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: "district_pro",
          organization: domainRow.organization_name || domain,
          credits_used: 0,
          limit: null,
        }),
      };
    }

    // 2. Check individual teacher record
    const { data: user } = await supabase
      .from("users")
      .select("*")
      .eq("email", email)
      .maybeSingle();

    if (!user) {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: "free",
          organization: "",
          credits_used: 0,
          limit: FREE_MONTHLY_LIMIT,
        }),
      };
    }

    let creditsUsed = user.credits_used || 0;
    const periodStart = new Date(user.billing_period_start).getTime();
    if (Date.now() - periodStart >= THIRTY_DAYS_MS) {
      creditsUsed = 0;
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        plan: user.tier === "pro" ? "pro" : "free",
        organization: "",
        credits_used: creditsUsed,
        limit: user.tier === "pro" ? null : FREE_MONTHLY_LIMIT,
      }),
    };
  } catch (err) {
    console.error("plan-status error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
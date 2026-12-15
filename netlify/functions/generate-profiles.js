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
    const promptText = body.promptText;
    const count = Math.max(1, parseInt(body.count || "1", 10));

    if (!email || !email.includes("@") || !promptText) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Missing email or promptText." }),
      };
    }

    const domain = email.split("@")[1];
    let accessPlan = "free";
    let organizationName = null;
    let userRecord = null;

    // 1. Check school/district domain license first
    const { data: domainRow } = await supabase
      .from("licensed_domains")
      .select("*")
      .eq("domain", domain)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (domainRow) {
      accessPlan = "district_pro";
      organizationName = domainRow.organization_name || domain;
    } else {
      // 2. Check or initialize individual teacher record
      let { data: existingUser } = await supabase
        .from("users")
        .select("*")
        .eq("email", email)
        .maybeSingle();

      if (!existingUser) {
        const { data: insertedUser, error: insertErr } = await supabase
          .from("users")
          .insert({
            email,
            tier: "free",
            credits_used: 0,
            billing_period_start: new Date().toISOString(),
          })
          .select()
          .single();

        if (insertErr) throw insertErr;
        existingUser = insertedUser;
      }

      userRecord = existingUser;

      // Reset 30-day cycle if expired
      const periodStart = new Date(userRecord.billing_period_start).getTime();
      if (Date.now() - periodStart >= THIRTY_DAYS_MS) {
        const nowIso = new Date().toISOString();
        const { data: resetUser } = await supabase
          .from("users")
          .update({ credits_used: 0, billing_period_start: nowIso })
          .eq("email", email)
          .select()
          .single();
        if (resetUser) userRecord = resetUser;
      }

      if (userRecord.tier === "pro") {
        accessPlan = "pro";
      } else if (userRecord.credits_used + count > FREE_MONTHLY_LIMIT) {
        return {
          statusCode: 402,
          body: JSON.stringify({
            error: "FREE_LIMIT_REACHED",
            message: `Free monthly limit (${FREE_MONTHLY_LIMIT} student summaries) reached. Upgrade to Teacher Pro for unlimited profiles.`,
            credits_used: userRecord.credits_used,
            limit: FREE_MONTHLY_LIMIT,
          }),
        };
      }
    }

    // 3. Call Gemini API with 3.x model fallback and per-model timeout
    const MODEL_SEQUENCE = [
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash",
      "gemini-3.8-flash",
    ];

    let geminiText = null;
    let modelUsed = null;
    const errorsByModel = [];

    for (const model of MODEL_SEQUENCE) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: promptText }] }],
            generationConfig: {
              temperature: 0.3,
              responseMimeType: "application/json",
              thinkingConfig: { thinkingBudget: 512 },
            },
          }),
          signal: AbortSignal.timeout(7000),
        });

        const rawText = await res.text();
        let data = {};
        try {
          data = JSON.parse(rawText);
        } catch (_) {
          // Non-JSON response body
        }

        if (res.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
          geminiText = data.candidates[0].content.parts[0].text;
          modelUsed = model;
          break;
        }

        const errMsg = data.error?.message || `HTTP ${res.status}`;
        console.warn(`[generate-profiles] ${model} failed (${res.status}): ${errMsg}`);
        errorsByModel.push(`${model}: ${errMsg}`);
      } catch (fetchErr) {
        const errMsg =
          fetchErr.name === "TimeoutError" || fetchErr.name === "AbortError"
            ? "Request timed out (7s)"
            : fetchErr.message;
        console.warn(`[generate-profiles] ${model} aborted/error: ${errMsg}`);
        errorsByModel.push(`${model}: ${errMsg}`);
      }
    }

    if (!geminiText) {
      return {
        statusCode: 502,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          error: "Gemini API failed",
          details: errorsByModel.join(" | "),
        }),
      };
    }

    // 4. Increment usage counter for individual accounts
    let updatedCredits = userRecord ? userRecord.credits_used + count : 0;
    if (userRecord) {
      await supabase
        .from("users")
        .update({ credits_used: updatedCredits })
        .eq("email", email);
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "ok",
        plan: accessPlan,
        organization: organizationName,
        credits_used: updatedCredits,
        limit: accessPlan === "free" ? FREE_MONTHLY_LIMIT : null,
        model: modelUsed,
        result: geminiText,
      }),
    };
  } catch (err) {
    console.error("generate-profiles error:", err);
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
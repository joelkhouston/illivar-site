# Illivar Website & Edge Manifest

- **Domain:** `https://illivar.com`
- **GitHub Repo:** `joelkhouston/illivar-site`
- **Netlify Site:** `incredible-scone-2edb92.netlify.app`
- **Publish Directory:** `.` (`netlify.toml`)
- **Functions Directory:** `netlify/functions` (`netlify.toml`)
- **Contact Inbox:** `connect@illivar.com`

## Routes & Surfaces
- `/` (`index.html`) — Root landing page + 60-second friction check + brand asset references
- `/ai-profile-creator/` (`ai-profile-creator/index.html`) — Add-on landing page & Stripe return URL
- `/ai-profile-creator/privacy.html` — OAuth/privacy policy
- `/ai-profile-creator/terms.html` — Terms of service
- `/EMC2/` — EMC² matrix / playbook route (verify folder or redirect rule in repo)
- `/assets/brand/*` — Hosted marks, lockups, and icon exports
- `/api/generate-profiles` → `/.netlify/functions/generate-profiles.js`
- `/api/plan-status` → `/.netlify/functions/plan-status.js`
- `/api/create-checkout` → `/.netlify/functions/create-checkout.js`
- `/api/stripe-webhook` → `/.netlify/functions/stripe-webhook.js`

## External Dependencies (Server-Side / Config)
- **Supabase:** `users` (`email`, `tier`, `credits_used`, `billing_period_start`, `stripe_customer_id`) and `licensed_domains` (`domain`, `organization_name`, `expires_at`)
- **Stripe:** Monthly (`STRIPE_PRICE_ID`), annual (`STRIPE_ANNUAL_PRICE_ID`), Customer Portal, and webhook signature verification
- **Gemini REST API:** Called from `generate-profiles.js` with 3.x fallback chain and `thinkingBudget: 512`
- **Apps Script Whitelist:** `https://illivar.com/` and `https://script.google.com/` only

## Required Netlify Environment Variables (Names Only)
- Supabase URL & service/server key
- Stripe secret key, webhook signing secret, monthly & annual price IDs
- Gemini API key

## Post-Deploy Smoke Checks
1. Confirm Netlify deploy is **Published** for the target commit.
2. Open `https://illivar.com/` and `https://illivar.com/ai-profile-creator/` (HTTP 200).
3. Open at least one SVG and one PNG under `https://illivar.com/assets/brand/` (HTTP 200, not SPA/HTML fallback).
4. Test `POST /api/plan-status` or run `runEMC2Debugger()` in Apps Script.

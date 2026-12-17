# Setting up Drift

You need three free accounts: **Supabase** (accounts, stories and recordings), **Stripe** (payments) and somewhere to host the site, either **GitHub Pages** or **Netlify**. Everything is done in your browser. It takes about an hour the first time.

Start in **Stripe test mode**, where no real money moves, and only switch to live once the test purchase works.

Never paste a secret key (`sk_...`, `whsec_...`, or Supabase's `service_role` / secret key) into `config.js`, a chat or an email. Secret keys only go into **Supabase > Edge Functions > Secrets**.

---

## 1. Supabase: database and sign-in

1. Go to supabase.com and sign up. Click **New project**.
   - Name: `drift`. Region: the one closest to your listeners, e.g. *Central EU (Frankfurt)*.
   - Choose a strong database password and save it in your password manager.
2. When the project is ready, open **SQL Editor > New query**. Paste all of `supabase/schema.sql` and click **Run**. You should see "Success. No rows returned".
3. Open another **New query**, paste `supabase/seed.sql` and click **Run**. This adds the three free sample stories.
4. Open **Project Settings > API** (on newer dashboards: the **Connect** button, or **Project Settings > API Keys**). Copy:
   - **Project URL** into `SUPABASE_URL` in `config.js`
   - The **anon** / **publishable** key into `SUPABASE_ANON_KEY` in `config.js`. This one is meant to be public. Do **not** use the `service_role` / secret key.

### Sign-in emails (important)
Supabase's built-in email only sends to members of your Supabase team, and only a few per hour. Real visitors won't get their sign-in link until you connect your own email sender:

1. Make a free account at an email service, e.g. Resend (3,000 emails/month free) or Brevo (300/day free), and verify a sending address.
2. In Supabase: **Authentication > Emails > SMTP Settings** (sometimes under *Project Settings > Authentication*). Turn on **custom SMTP** and fill in the host, port, username and password that service gives you.
3. Optional: in **Authentication > Emails > Templates**, edit the "Magic Link" email to say "Sign in to Drift".

### Where people come back after clicking the link
**Authentication > URL Configuration**:
- **Site URL**: your site's address from step 2, e.g. `https://yourname.github.io/drift/`
- **Redirect URLs**: add the same address. While testing on your own computer you can also add `http://localhost:8000/`.

---

## 2. Hosting on a free address

Pick one.

**GitHub Pages** (address like `https://yourname.github.io/drift/`):
1. Put these files in a GitHub repository (Claude can push them for you).
2. In the repository: **Settings > Pages > Build and deployment**. Choose *Deploy from a branch*, branch `main`, folder `/ (root)`. Save.
3. After about a minute the address appears at the top of that page.

**Netlify** (address like `https://drift-sleep.netlify.app`):
1. Go to app.netlify.com/drop and drag the whole `drift-site` folder onto the page.
2. Under **Site configuration > Change site name**, pick a name.

Later you can attach your own domain (about €10/year) in either one.

After every change to `config.js`, push or re-drop the files.

---

## 3. Stripe: the €1.89 product and payment link

1. Sign up at stripe.com. Make sure the **Test mode** switch (top right) is on.
2. **Product catalog > Add product**:
   - Name: `Drift Unlimited`. Description: `Every sleep story and recording on Drift.`
   - Pricing: **One-off**, **1.89 EUR**. Save.
   - (For a monthly plan instead, choose **Recurring > Monthly**, and set `ONE_TIME: false` in `config.js`.)
3. **Payment Links > New**. Select `Drift Unlimited`.
   - Leave **Let customers adjust quantity** off.
   - **After payment** tab: choose **Don't show confirmation page** and enter your site address with `?paid=1` on the end, e.g. `https://yourname.github.io/drift/?paid=1`.
   - Create the link, then copy it into `STRIPE_PAYMENT_LINK` in `config.js`. It looks like `https://buy.stripe.com/test_...`.

The site adds each buyer's account id to the link automatically, so Stripe knows whose library to unlock.

---

## 4. The webhook: unlocking the library after payment

**4a. Create the function in Supabase**
1. **Edge Functions > Deploy a new function > Via Editor**.
2. Name it exactly `stripe-webhook`. Replace the sample code with all of `supabase/functions/stripe-webhook/index.ts`. Click **Deploy**.
3. Open the function's **Details** (or **Settings**) and turn **OFF** *Verify JWT / Enforce JWT verification*. Stripe has no Supabase login, so this has to be off. The code checks Stripe's own signature instead.
4. Copy the function URL. It looks like `https://<your-project>.supabase.co/functions/v1/stripe-webhook`.

**4b. Point Stripe at it**
1. In Stripe: **Developers > Webhooks** (in some accounts: **Workbench > Webhooks**) **> Add endpoint / Add destination**.
2. Endpoint URL: the function URL from 4a.
3. Select these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `charge.refunded`
   - `customer.subscription.deleted` (only for a monthly plan)
4. Save, then reveal and copy the **Signing secret** (`whsec_...`).

**4c. Give the function its two secrets**
1. In Stripe: **Developers > API keys**. Copy the **Secret key** (`sk_test_...`).
2. In Supabase: **Edge Functions > Secrets** (or *Project Settings > Edge Functions*). Add:
   - `STRIPE_SECRET_KEY` = the `sk_test_...` key
   - `STRIPE_WEBHOOK_SECRET` = the `whsec_...` secret

---

## 5. Test it end to end

1. Open your site and sign in with your email. Click the link in the email.
2. **Make yourself the admin.** In Supabase **SQL Editor**, run this with your own email:
   ```sql
   update public.profiles set is_admin = true
   where id = (select id from auth.users where email = 'YOUR-EMAIL-HERE');
   ```
   As admin you see everything and get **Make free / Hide from library / Remove** buttons on each story. Admins count as unlimited, so use a **second email address** to test buying.
3. Sign out and sign in with the second address. Click a locked story, then **Continue to payment**.
4. Pay with Stripe's test card **4242 4242 4242 4242**, any future expiry date, any CVC and any postcode.
5. You land back on Drift with "Thank you! Unlocking your library…" and then an **Unlimited** badge.

**If it doesn't unlock:**
- In Stripe: open **Webhooks >** your endpoint, then look at the recent deliveries.
  - A 400 error means the `STRIPE_WEBHOOK_SECRET` is wrong.
  - A 401 error means *Verify JWT* is still on.
- In Supabase: open **Edge Functions > stripe-webhook > Logs**.

Also try sharing a story with a recording, and use the **Make free** button to choose which stories non-paying visitors can read.

---

## 6. Going live

1. In Stripe, complete **Activate payments**: your details, plus a bank account (IBAN) for payouts.
2. Switch **Test mode off**. Products, Payment Links, webhooks and keys are separate in live mode, so repeat steps 3, 4b and 4c there:
   - Make a live product and payment link, and put the live link (`https://buy.stripe.com/...`, without `test_`) in `config.js`.
   - Make a live webhook endpoint with the same URL and events.
   - In Supabase, replace both secrets with the live `sk_live_...` key and the new `whsec_...` secret.
3. Fill in every highlighted blank in `terms.html` and `privacy.html`, and have them checked for your country.
4. Make one real purchase yourself, then refund it in Stripe. This confirms that refunds remove access.

---

## Good to know

- **Stripe fees.** Standard European cards cost about 1.5% + €0.25 per payment, so roughly €0.28 of each €1.89 (around 15%). Check Stripe's pricing page for your country.
- **VAT.** Digital sales to EU consumers carry VAT. The €1.89 is shown as VAT-inclusive. Stripe Tax can calculate it (it has its own fee), and the EU One-Stop-Shop (OSS) handles cross-border VAT. Ask an accountant what applies to you.
- **Supabase free plan.** 500 MB database and 1 GB file storage, which is room for a few hundred recordings. Free projects pause after about a week with no visitors; you can un-pause them from the dashboard. Upgrade (around $25/month) once you have regular listeners.
- **Moderation.** Anyone signed in can share. As admin you can hide or remove any story from the reader view. Check new uploads regularly.
- **Choosing free stories.** New uploads start as paid-only. Mark a few as free with **Make free**, so visitors can try Drift before buying.

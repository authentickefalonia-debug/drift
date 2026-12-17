# Drift — sleep stories

A community library of slow bedtime stories for falling asleep. Visitors read, listen or have stories read aloud, with rain/ocean sounds and a sleep timer. Signed-in visitors share their own stories and recordings. A one-off €1.89 payment through Stripe unlocks every story.

- Static site (`index.html`, `style.css`, `app.js`, `config.js`): host it free on GitHub Pages or Netlify
- Supabase: email sign-in, stories database with row-level security, private audio storage (`supabase/schema.sql`, `supabase/seed.sql`)
- Stripe Payment Link plus a Supabase Edge Function webhook that unlocks the buyer's account (`supabase/functions/stripe-webhook`)

**Start with [SETUP.md](SETUP.md).**

// Drift settings. These values are safe to be public.
// Fill them in by following SETUP.md.
window.DRIFT = {
  // Supabase > Project Settings > API (or "Connect"): Project URL
  SUPABASE_URL: "",
  // Supabase > Project Settings > API Keys: the "anon" / "publishable" key (NOT the service_role / secret key)
  SUPABASE_ANON_KEY: "",
  // Stripe > Payment Links > your €1.89 link, e.g. https://buy.stripe.com/test_abc123
  STRIPE_PAYMENT_LINK: "",
  // Shown on the buttons and in the payment window
  PRICE_LABEL: "€1.89",
  // true for a single payment, false if your Payment Link is a monthly subscription
  ONE_TIME: true,
};

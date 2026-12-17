{
const C = window.DRIFT || {};
const MOODS = [["rain","Rain"],["sea","Sea"],["forest","Forest"],["night","Night sky"],["home","Cosy home"],["travel","Slow journey"],["fable","Fairy tale"]];
const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const mins = w => Math.max(1, Math.round((w || 0) / 110));
const moodName = k => (MOODS.find(m => m[0] === k) || ["", "Story"])[1];
const show = (el, on) => el.classList.toggle("hide", !on);

let sb = null, session = null, profile = null, cards = [], mood = "", cur = null, reading = false;
const configured = C.SUPABASE_URL && C.SUPABASE_ANON_KEY && window.supabase;
const premium = () => !!(profile && (profile.is_premium || profile.is_admin));
const admin = () => !!(profile && profile.is_admin);
const uid = () => session?.user?.id || null;

/* ---------- static UI ---------- */
$("moods").innerHTML = `<button class="chip" aria-pressed="true" data-m="">All</button>` +
  MOODS.map(([k, l]) => `<button class="chip" aria-pressed="false" data-m="${k}">${l}</button>`).join("");
$("fm").innerHTML = MOODS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
$("moods").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  mood = b.dataset.m;
  for (const c of $("moods").children) c.setAttribute("aria-pressed", c === b);
  render();
};
$("q").oninput = render; $("len").onchange = render; $("access").onchange = render;
const price = C.PRICE_LABEL || "€1.89";
$("unlockNav").textContent = `Unlock all · ${price}`;
document.querySelector("#payDlg .price").textContent = price + (C.ONE_TIME === false ? " / month" : "");
if (C.ONE_TIME === false) document.querySelector("#payDlg .perks li:nth-child(2)").textContent = "Cancel any time";

/* ---------- library ---------- */
function canRead(c) { return c.is_free || premium() || (uid() && c.user_id === uid()); }
function render() {
  const q = $("q").value.trim().toLowerCase(), L = $("len").value, A = $("access").value;
  const rows = cards.filter(c =>
    (!mood || c.mood === mood) &&
    (!q || (c.title + " " + c.author_name + " " + c.excerpt).toLowerCase().includes(q)) &&
    (!L || (L === "s" ? mins(c.words) < 10 : L === "m" ? mins(c.words) <= 20 : mins(c.words) > 20)) &&
    (!A || (A === "free" ? c.is_free : c.has_audio)));
  $("list").innerHTML = rows.map(c => {
    const open = canRead(c);
    const len = c.has_audio ? "Audio" + (c.words > 60 ? ` · ${mins(c.words)} min read` : "") : `${mins(c.words)} min`;
    return `<button class="card${open ? "" : " locked"}" data-id="${esc(c.id)}">
      <span class="m">${esc(moodName(c.mood))} · ${esc(len)}${c.is_free && !premium() ? " · Free" : ""}</span>
      <h3>${esc(c.title)}</h3><p>${esc(c.excerpt)}${c.excerpt.length >= 220 ? "…" : ""}</p>
      <span class="by">by ${esc(c.author_name || "Anonymous")}</span></button>`;
  }).join("");
  if (cards.length) $("state").textContent = rows.length ? "" : "No stories match yet. Maybe you could write the first one.";
}
$("list").onclick = e => { const c = e.target.closest(".card"); if (c) openStory(c.dataset.id); };
$("tonight").onclick = () => {
  const pool = cards.filter(canRead);
  if (pool.length) openStory(pool[Math.floor(Math.random() * pool.length)].id);
};

async function loadCards() {
  const { data, error } = await sb.from("story_cards").select("*").order("created_at", { ascending: false }).limit(1000);
  if (error) { $("state").textContent = "The library couldn't be opened just now. Please try again in a moment."; console.error(error); return; }
  cards = data || [];
  if (!cards.length) $("state").textContent = "No stories yet. Be the first to share one.";
  render();
}

/* ---------- reader ---------- */
const paras = t => String(t || "").split(/\n\s*\n/).map(p => p.replace(/\s+/g, " ").trim()).filter(Boolean);
async function openStory(id) {
  const card = cards.find(c => c.id === id);
  if (!card) return;
  if (!canRead(card)) return askToPay(card);
  const { data: s, error } = await sb.from("stories").select("*").eq("id", id).maybeSingle();
  if (error || !s) return askToPay(card);
  cur = s; stopRead();
  $("rt").textContent = s.title;
  const words = paras(s.body).join(" ").split(" ").filter(Boolean).length;
  $("rm").textContent = `by ${s.author_name || "Anonymous"}` + (words > 60 ? ` · about ${mins(words)} minutes` : "") + (s.hidden ? " · hidden" : "");
  $("body").innerHTML = paras(s.body).map(p => `<p>${esc(p)}</p>`).join("");
  show($("play"), words > 60 && !!synth);
  const pl = $("player"); pl.pause(); pl.removeAttribute("src"); show(pl, false);
  if (s.audio_path) {
    const { data: u } = await sb.storage.from("audio").createSignedUrl(s.audio_path, 6 * 3600);
    if (u?.signedUrl) { pl.src = u.signedUrl; show(pl, true); }
  }
  show($("del"), admin() || (uid() && s.user_id === uid()));
  show($("adminBar"), admin());
  $("toggleFree").textContent = s.is_free ? "Make paid" : "Make free";
  $("toggleHide").textContent = s.hidden ? "Show in library" : "Hide from library";
  $("reader").classList.add("on"); document.body.style.overflow = "hidden"; $("close").focus();
}
function closeReader() {
  stopRead(); $("player").pause();
  $("reader").classList.remove("on"); document.body.style.overflow = "";
  setAmb(""); $("amb").value = "";
}
$("close").onclick = closeReader;
addEventListener("keydown", e => { if (e.key === "Escape" && $("reader").classList.contains("on")) closeReader(); });

$("del").onclick = async () => {
  const b = $("del");
  if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Tap again to remove"; return; }
  b.dataset.c = ""; b.textContent = "Remove";
  const { error } = await sb.from("stories").delete().eq("id", cur.id);
  if (error) return console.error(error);
  if (cur.audio_path) await sb.storage.from("audio").remove([cur.audio_path]);
  closeReader(); loadCards();
};
async function adminSet(patch) {
  const { data, error } = await sb.from("stories").update(patch).eq("id", cur.id).select().maybeSingle();
  if (error || !data) return console.error(error);
  await loadCards(); openStory(cur.id);
}
$("toggleFree").onclick = () => adminSet({ is_free: !cur.is_free });
$("toggleHide").onclick = () => adminSet({ hidden: !cur.hidden });

/* ---------- read aloud (the browser's own voices) ---------- */
const synth = window.speechSynthesis;
const enVoices = () => synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
function fillVoices() {
  const vs = enVoices();
  $("voice").innerHTML = vs.length ? vs.map((v, i) => `<option value="${i}">${esc(v.name)}</option>`).join("") : `<option value="">Default</option>`;
}
fillVoices(); if (synth) synth.onvoiceschanged = fillVoices;
function mark(i) {
  [...$("body").children].forEach((p, j) => p.classList.toggle("now", j === i));
  const p = $("body").children[i];
  if (p) p.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
}
function startRead() {
  const ps = paras(cur.body), rate = +$("rate").value, v = enVoices()[$("voice").value];
  reading = true; $("play").textContent = "❚❚ Stop"; synth.cancel();
  ps.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.rate = rate; u.pitch = .9; u.volume = .9; if (v) u.voice = v;
    u.onstart = () => mark(i);
    if (i === ps.length - 1) u.onend = stopRead;
    synth.speak(u);
  });
}
function stopRead() { reading = false; $("play").textContent = "▶ Read aloud"; mark(-1); try { synth?.cancel(); } catch (e) {} }
$("play").onclick = () => reading ? stopRead() : startRead();

/* ---------- ambient sound, generated in the browser ---------- */
let ac = null, amb = null;
function setAmb(kind) {
  if (amb) { try { amb.g.gain.setTargetAtTime(0, ac.currentTime, .5); const a = amb; setTimeout(() => a.src.stop(), 1500); } catch (e) {} amb = null; }
  if (!kind) return;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch (e) { return; }
  const n = ac.sampleRate * 4, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0); let last = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (kind === "rain") d[i] = w * .35; else { last = (last + .02 * w) / 1.02; d[i] = last * 3.2; } }
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ac.createBiquadFilter(); f.type = kind === "rain" ? "bandpass" : "lowpass";
  f.frequency.value = kind === "rain" ? 1400 : kind === "sea" ? 600 : 300; f.Q.value = .6;
  const g = ac.createGain(); g.gain.value = 0;
  src.connect(f).connect(g).connect(ac.destination);
  if (kind === "sea") { const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .09; lg.gain.value = .18; lfo.connect(lg).connect(g.gain); lfo.start(); }
  src.start(); g.gain.setTargetAtTime(kind === "sea" ? .22 : .18, ac.currentTime, 1.5); amb = { src, g };
}
$("amb").onchange = e => setAmb(e.target.value);

/* ---------- sleep timer ---------- */
let tmr = null;
$("timer").onchange = e => {
  clearTimeout(tmr); $("dim").style.opacity = 0;
  const m = +e.target.value; if (!m) return;
  tmr = setTimeout(() => {
    $("dim").style.opacity = .85;
    const pl = $("player"); const v0 = pl.volume; let k = 0;
    const fade = setInterval(() => { k++; pl.volume = Math.max(0, v0 * (1 - k / 60)); if (k >= 60) clearInterval(fade); }, 1000);
    setTimeout(() => { stopRead(); pl.pause(); pl.volume = v0; setAmb(""); $("amb").value = ""; $("timer").value = "0"; }, 60000);
  }, m * 60000 - 60000);
};
$("dim").onclick = () => $("dim").style.opacity = 0;

/* ---------- sign in ---------- */
function askToSignIn(why) {
  $("authWhy").textContent = why || "We'll email you a sign-in link. No password needed.";
  $("authMsg").textContent = ""; $("authDlg").showModal(); $("email").focus();
}
$("signin").onclick = () => askToSignIn();
$("authCancel").onclick = () => $("authDlg").close();
$("authForm").onsubmit = async e => {
  e.preventDefault();
  $("sendLink").disabled = true; $("authMsg").textContent = "Sending…";
  const back = location.origin + location.pathname;
  const { error } = await sb.auth.signInWithOtp({ email: $("email").value.trim(), options: { emailRedirectTo: back } });
  $("sendLink").disabled = false;
  $("authMsg").textContent = error ? "Couldn't send the link: " + error.message : "Check your inbox and tap the link. You can close this window.";
};
$("signout").onclick = async () => { await sb.auth.signOut(); };

async function loadProfile() {
  profile = null;
  if (uid()) {
    const { data } = await sb.from("profiles").select("*").eq("id", uid()).maybeSingle();
    profile = data;
  }
  show($("signin"), !uid()); show($("signout"), !!uid());
  show($("premiumBadge"), premium()); show($("unlockNav"), !premium());
  render();
}

/* ---------- pay ---------- */
let pending = null;
function askToPay(card) {
  pending = card || null;
  $("payWhy").textContent = card ? `"${card.title}" is part of the full library.` : "Get every story and recording on Drift.";
  $("payDlg").showModal();
}
$("unlockNav").onclick = () => askToPay(null);
$("payCancel").onclick = () => $("payDlg").close();
$("payGo").onclick = () => {
  if (!C.STRIPE_PAYMENT_LINK) { $("payWhy").textContent = "Payments aren't set up yet."; return; }
  if (!uid()) { $("payDlg").close(); askToSignIn("Sign in first, so your purchase is saved to your account on every device."); return; }
  const u = new URL(C.STRIPE_PAYMENT_LINK);
  u.searchParams.set("client_reference_id", uid());
  if (session.user.email) u.searchParams.set("prefilled_email", session.user.email);
  location.href = u.toString();
};
async function afterPayment() {
  const b = $("paidBanner"); show(b, true);
  b.textContent = "Thank you! Unlocking your library…";
  history.replaceState(null, "", location.pathname + location.hash);
  for (let i = 0; i < 15; i++) {
    await loadProfile();
    if (premium()) { b.textContent = "Your library is unlocked. Sleep well."; setTimeout(() => show(b, false), 6000); return; }
    await new Promise(r => setTimeout(r, 2000));
  }
  b.textContent = "Payment received. It can take a minute to unlock — refresh the page shortly. If it doesn't, contact us with your receipt.";
}

/* ---------- share a story ---------- */
$("fb").oninput = () => {
  const w = $("fb").value.trim().split(/\s+/).filter(Boolean).length;
  $("wc").textContent = `${w} words · about ${mins(w)} min read aloud`;
};
$("f").onsubmit = async e => {
  e.preventDefault();
  const m = $("msg");
  if (!sb) { m.textContent = "The site isn't connected yet."; return; }
  if (!uid()) { askToSignIn("Sign in to share a story, so you can edit or remove it later."); return; }
  const file = $("fau").files[0], body = $("fb").value.trim();
  if (!file && body.length < 300) { m.textContent = "Write at least a few paragraphs (300+ characters), or add a recording."; return; }
  if (file && file.size > 50 * 1024 * 1024) { m.textContent = "That recording is over 50 MB. Try exporting it as an MP3."; return; }
  $("fsend").disabled = true; m.textContent = file ? "Uploading recording…" : "Publishing…";
  let audio_path = null;
  try {
    if (file) {
      const ext = (file.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
      audio_path = `${uid()}/${crypto.randomUUID()}.${ext}`;
      const { error } = await sb.storage.from("audio").upload(audio_path, file, { contentType: file.type || "audio/mpeg" });
      if (error) throw error;
    }
    const { error } = await sb.from("stories").insert({
      title: $("ft").value.trim(), author_name: $("fa").value.trim() || "Anonymous",
      mood: $("fm").value, body, audio_path, user_id: uid(),
    });
    if (error) { if (audio_path) await sb.storage.from("audio").remove([audio_path]); throw error; }
    $("f").reset(); $("wc").textContent = "0 words";
    m.textContent = "Published. Thank you — someone will sleep better tonight.";
    await loadCards(); location.hash = "library";
  } catch (err) {
    console.error(err); m.textContent = "Couldn't publish: " + (err.message || "please try again.");
  } finally { $("fsend").disabled = false; }
};

/* ---------- start ---------- */
if (!configured) {
  $("state").textContent = "This site isn't connected to its database yet. Fill in config.js (see SETUP.md).";
} else {
  sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
  const paid = new URLSearchParams(location.search).has("paid");
  sb.auth.onAuthStateChange((_ev, s) => {
    const changed = uid() !== (s?.user?.id || null);
    session = s;
    if (changed) setTimeout(async () => { await loadProfile(); if ($("authDlg").open) $("authDlg").close(); }, 0);
  });
  sb.auth.getSession().then(async ({ data }) => {
    session = data.session;
    await loadProfile();
    await loadCards();
    if (paid) afterPayment();
  });
}
}

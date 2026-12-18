// WeFix site behaviour. No dependencies.

// Where "Upload a photo" should go once the app exists. Leave empty to keep links inert.
const APP_URL = "https://djgl.lol/wefix";

// Waitlist endpoint: a URL that accepts a POST with form fields (email, consent) and returns 2xx.
// While empty, the section is shown but the form is disabled ("Opening soon").
const WAITLIST_URL = "https://djgl.lol/wefix/api/waitlist";

// Public prices from the WeFix control plane. If this fails, the placeholder text stays.
const PRICING_URL = "https://djgl.lol/wefix/api/pricing";

// ?theme=warm switches to palette B (navy / peach / sand) for comparing.
(function theme() {
  const t = new URLSearchParams(location.search).get("theme");
  if (t === "warm") document.documentElement.dataset.theme = "warm";
})();

document.querySelectorAll("[data-app-link]").forEach((a) => {
  if (APP_URL) a.href = APP_URL;
  else a.addEventListener("click", (e) => e.preventDefault());
});

// ---------- before/after sliders ----------
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function setPos(compare, value) {
  compare.style.setProperty("--pos", value + "%");
  compare.querySelector("input").value = value;
}

document.querySelectorAll(".compare").forEach((compare) => {
  const input = compare.querySelector("input");
  input.addEventListener("input", () => compare.style.setProperty("--pos", input.value + "%"));
});

// One sweep on load: the pixels resolve as the handle travels right. Cancelled by any input.
(function intro() {
  const compare = document.querySelector('[role="tabpanel"]:not([hidden]) .compare');
  if (!compare) return;
  if (reduceMotion) { setPos(compare, 50); return; }

  let cancelled = false;
  const stop = () => { cancelled = true; };
  compare.addEventListener("pointerdown", stop, { once: true });
  compare.addEventListener("keydown", stop, { once: true });

  const from = 96, to = 46, duration = 1700;
  const start = performance.now() + 350;
  setPos(compare, from);
  (function frame(now) {
    if (cancelled) return;
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    const eased = 1 - Math.pow(1 - t, 3);
    setPos(compare, from + (to - from) * eased);
    if (t < 1) requestAnimationFrame(frame);
  })(performance.now());
})();

// ---------- tabs ----------
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab) {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(t.getAttribute("aria-controls"));
    panel.hidden = !on;
    if (on) setPos(panel.querySelector(".compare"), 50);
  });
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    selectTab(next);
  });
});

// ---------- waitlist ----------
(function waitlist() {
  const form = document.getElementById("waitlist-form");
  if (!form) return;
  const status = form.querySelector(".wl-status");
  const email = form.elements.email;
  const button = form.querySelector("button");

  // No endpoint yet: show the offer, but keep the form closed so nobody types an email into nothing.
  if (!WAITLIST_URL) {
    [...form.elements].forEach((el) => { el.disabled = true; });
    button.textContent = "Opening soon";
    status.textContent = "The waitlist opens shortly. Check back soon.";
    return;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    status.textContent = "";
    if (form.elements.website.value) return; // honeypot
    if (!form.checkValidity()) {
      status.textContent = !email.validity.valid
        ? "Enter a valid email address."
        : "Tick the box to agree to be emailed.";
      (!email.validity.valid ? email : form.elements.consent).focus();
      return;
    }
    button.disabled = true;
    try {
      const res = await fetch(WAITLIST_URL, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(res.status);
      form.reset();
      status.textContent = "You're on the list. We'll email you at launch.";
      if (window.wefixAnalytics) document.dispatchEvent(new Event("wefix:waitlist-joined"));
    } catch (err) {
      status.textContent = "That didn't go through. Check your connection and try again.";
    } finally { button.disabled = false; }
  });
})();

// ---------- live pricing ----------
(function pricing() {
  const box = document.getElementById("pack-live");
  const status = document.getElementById("pack-status");
  if (!box || !PRICING_URL || !window.fetch) {
    if (status) { status.hidden = true; status.textContent = ""; }
    return;
  }
  if (status) { status.hidden = false; status.textContent = "Loading current prices…"; }
  const eur = (n, d) => "€" + Number(n).toLocaleString("en-IE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const credits = (n) => n + (n === 1 ? " credit" : " credits");
  const hideStatus = () => { if (status) { status.hidden = true; status.textContent = ""; } };
  const fallback = () => { hideStatus(); box.hidden = true; };
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, 8000);
  fetch(PRICING_URL, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((p) => {
      const packs = Array.isArray(p.packs) ? p.packs.filter((k) => k && typeof k.name === "string" && k.name.trim() && Number(k.credits) > 0 && Number(k.price_eur) >= 0) : [];
      if (!packs.length) { fallback(); return; }
      const grid = document.getElementById("pack-grid");
      grid.replaceChildren();
      packs.forEach((k) => {
        const card = document.createElement("div");
        card.className = "pack-card";
        const name = document.createElement("b"); name.textContent = k.name;
        const price = document.createElement("span"); price.className = "pack-price"; price.textContent = eur(k.price_eur, 2);
        const per = Number.isFinite(Number(k.per_credit_eur)) ? Number(k.per_credit_eur) : (k.price_eur / k.credits);
        const small = document.createElement("small"); small.textContent = credits(k.credits) + " · " + eur(per, 3) + " per credit";
        card.append(name, price, small);
        grid.appendChild(card);
      });
      const c = p.costs || {};
      const costs = document.getElementById("pack-costs");
      if (costs && [c.upscale, c.restore, c.both].every((n) => Number.isInteger(n) && n >= 0)) {
        costs.textContent = "Upscale " + credits(c.upscale) + ". Restore " + credits(c.restore) + ". Restore and upscale together " + credits(c.both) + ".";
      }
      const note = document.getElementById("pack-note");
      if (note) note.textContent = p.vat_included === false
        ? "Upscaling, restoration and both together use the same credits."
        : "Upscaling, restoration and both together use the same credits. Prices include VAT.";
      const row = document.getElementById("pack-from");
      if (row) {
        const low = Math.min(...packs.map((k) => Number.isFinite(Number(k.per_credit_eur)) ? Number(k.per_credit_eur) : (k.price_eur / k.credits)));
        row.textContent = "from " + eur(low, 3) + " ";
        const sm = document.createElement("small"); sm.textContent = "per credit"; row.appendChild(sm);
      }
      const launch = document.getElementById("pack-launch-note");
      if (launch) launch.textContent = "Pack prices and credit costs are loaded from the current WeFix price list.";
      hideStatus();
      box.hidden = false;
    })
    .catch(fallback)
    .finally(() => clearTimeout(timer));
})();

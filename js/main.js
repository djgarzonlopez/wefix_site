// WeFix site behaviour. No dependencies.

// Where "Upload a photo" should go once the app exists. Leave empty to keep links inert.
const APP_URL = "";

// Waitlist endpoint: a URL that accepts a POST with form fields (email, consent) and returns 2xx.
// While empty, the waitlist section stays hidden. Add ?waitlist=preview to the URL to see it anyway.
const WAITLIST_URL = "";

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
  const section = document.getElementById("waitlist");
  const form = document.getElementById("waitlist-form");
  if (!section || !form) return;
  const preview = new URLSearchParams(location.search).get("waitlist") === "preview";
  if (!WAITLIST_URL && !preview) return;
  section.hidden = false;

  const status = form.querySelector(".wl-status");
  const email = form.elements.email;
  const button = form.querySelector("button");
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
    if (!WAITLIST_URL) { status.textContent = "Preview only: no waitlist endpoint is set yet."; return; }
    button.disabled = true;
    try {
      const res = await fetch(WAITLIST_URL, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(res.status);
      form.reset();
      status.textContent = "You're on the list. We'll email you at launch.";
    } catch (err) {
      status.textContent = "That didn't go through. Check your connection and try again.";
    } finally { button.disabled = false; }
  });
})();

"use strict";

const APP_VERSION = "v4";   // shown top-right, so it's obvious which page code a browser is running
document.getElementById("ver").textContent = APP_VERSION;
const view = document.getElementById("view");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const enc = encodeURIComponent;

async function api(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
}

// Image tag that explains itself if this browser can't decode the file (e.g. HEIC outside Chrome/Safari).
function img(url, alt = "") {
  return `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" onerror="imgFail(this)">`;
}
window.imgFail = el => {
  const ext = (el.src.split(".").pop() || "").toUpperCase();
  el.outerHTML = `<div class="img-fail">This browser can't display ${esc(decodeURIComponent(ext))} files.<br>Try Chrome or Safari.</div>`;
};

let keyHandler = null;          // the judge view installs one; others clear it
document.addEventListener("keydown", e => keyHandler?.(e));

// ---- Router ---------------------------------------------------------------
async function route() {
  keyHandler = null;
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const section = parts[0] || "players";
  document.querySelectorAll("[data-nav]").forEach(a =>
    a.classList.toggle("active", a.dataset.nav === (section === "p" ? "players" : section)));
  try {
    if (section === "p" && parts[2] !== undefined) await showJudge(parts[1], parts[2]);
    else if (section === "p") await showGallery(parts[1]);
    else if (section === "descriptions") await showDescriptions();
    else if (section === "leaderboard") await showLeaderboard();
    else await showPlayers();
  } catch (err) {
    view.innerHTML = `<div class="empty">Something went wrong: ${esc(err.message)}</div>`;
  }
}
window.addEventListener("hashchange", route);
route();

// ---- Players ----------------------------------------------------------------
async function showPlayers() {
  const players = await api("/api/players");
  document.title = "Players – Scavenger Hunt";
  if (!players.length) { view.innerHTML = `<div class="empty">No player folders found.</div>`; return; }
  view.innerHTML = `
    <h1>Players</h1>
    <p class="sub">${players.length} couples · ${players.reduce((a, p) => a + p.photoCount, 0)} photos</p>
    <div class="players">
      ${players.map(p => `
        <a class="player-card" href="#/p/${enc(p.player)}">
          <div class="cover">${p.cover ? img(p.cover, p.player) : ""}</div>
          <div class="body">
            <div class="name">${esc(p.player)}</div>
            <div class="stats">${p.photoCount} photos · ${p.judged} judged · ${p.scoreSum} pts from photos</div>
            <div class="progress"><div style="width:${p.photoCount ? 100 * p.judged / p.photoCount : 0}%"></div></div>
          </div>
        </a>`).join("")}
    </div>`;
}

// ---- Gallery ----------------------------------------------------------------
async function showGallery(player) {
  const photos = await api(`/api/players/${enc(player)}/photos`);
  document.title = `${player} – Scavenger Hunt`;
  const counted = photos.filter(p => !p.excluded);
  const judged = counted.filter(p => p.description || p.score).length;
  view.innerHTML = `
    <div class="crumbs"><a href="#/">Players</a> ›</div>
    <h1>${esc(player)}</h1>
    <p class="sub">${counted.length} photos · ${judged} judged · ${counted.reduce((a, p) => a + (p.score || 0), 0)} pts from photos</p>
    <div class="grid">
      ${photos.map(p => thumb(player, p)).join("") || `<div class="empty">No photos in this folder.</div>`}
    </div>`;
}

function thumb(player, p, extraClass = "") {
  const desc = p.description
    ? `<span class="d">${esc(p.description)}</span>`
    : `<span class="d none">${p.suggestion ? esc(p.suggestion) + "?" : "no description"}</span>`;
  return `
    <a class="thumb ${p.excluded ? "excluded" : ""} ${extraClass}" href="#/p/${enc(player)}/${enc(p.file)}" title="${esc(p.file)}">
      ${img(p.url, p.description)}
      ${p.score ? `<span class="badge">★ ${p.score}</span>` : ""}
      <div class="cap">${desc}</div>
    </a>`;
}

// ---- Judge one photo --------------------------------------------------------
async function showJudge(player, file) {
  const [photos, descs] = await Promise.all([
    api(`/api/players/${enc(player)}/photos`),
    api("/api/descriptions"),
  ]);
  document.getElementById("descList").innerHTML =
    descs.map(d => `<option value="${esc(d.description)}">`).join("");

  let i = photos.findIndex(p => p.file === file);
  if (i < 0) { view.innerHTML = `<div class="empty">Photo not found.</div>`; return; }
  const p = photos[i];
  const prev = photos[i - 1], next = photos[i + 1];
  document.title = `${player} ${i + 1}/${photos.length} – Scavenger Hunt`;

  view.innerHTML = `
    <div class="crumbs"><a href="#/">Players</a> › <a href="#/p/${enc(player)}">${esc(player)}</a> ›</div>
    <div class="judge">
      <div class="stage ${p.excluded ? "excluded" : ""}" id="stage">
        ${img(p.url, p.description)}
        <button class="navbtn prev" id="prevBtn" tabindex="-1" title="Previous (←)" ${prev ? "" : "disabled"}>‹</button>
        <button class="navbtn next" id="nextBtn" tabindex="-1" title="Next (→)" ${next ? "" : "disabled"}>›</button>
      </div>
      <aside class="side">
        <div>
          <div style="font-size:20px;font-weight:600">${esc(player)}</div>
          <div class="pos">Photo ${i + 1} of ${photos.length}</div>
          <div class="fname">${esc(p.file)}</div>
        </div>
        <div>
          <label for="desc">Description</label>
          <input type="text" id="desc" list="descList" autocomplete="off" value="${esc(p.description)}"
                 placeholder="${esc(p.suggestion || "What is this a photo of?")}">
          <div class="hint" id="hint"></div>
        </div>
        <div>
          <label>Score</label>
          <div class="scores" id="scores">
            ${[1, 2, 3, 4, 5].map(n => `<button data-s="${n}" class="${p.score === n ? "on" : ""}" tabindex="-1" title="Score ${n} (${n})">${n}</button>`).join("")}
            <button data-s="" class="clear ${p.score ? "" : "idle"}" id="clearBtn" tabindex="-1" title="Clear score (0, Delete or Backspace)">✕</button>
          </div>
        </div>
        <div class="row">
          <button class="btn danger ${p.excluded ? "on" : ""}" id="exclBtn" title="Doesn't count (X)">
            ${p.excluded ? "Excluded" : "Exclude photo"}</button>
          <span class="status" id="status"></span>
        </div>
        <div class="keys">
          <kbd>Enter</kbd> anywhere: save + next photo<br>
          <kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> description → scores → Exclude<br>
          <kbd>Tab</kbd> in empty description: accept suggestion<br>
          <kbd>1</kbd>–<kbd>5</kbd> score · <kbd>0</kbd> / <kbd>Del</kbd> clear score<br>
          In scores: <kbd>←</kbd> <kbd>→</kbd> pick · <kbd>Space</kbd> set · <kbd>Enter</kbd> set + next<br>
          On Exclude: <kbd>Space</kbd> toggle<br>
          Nothing focused (<kbd>Esc</kbd>): <kbd>←</kbd> <kbd>→</kbd> prev / next ·
          <kbd>PgUp</kbd> <kbd>PgDn</kbd> always<br>
          <kbd>D</kbd> edit description · <kbd>X</kbd> exclude · <kbd>Esc</kbd> back to gallery
        </div>
      </aside>
    </div>`;

  const desc = document.getElementById("desc");
  const hint = document.getElementById("hint");
  const status = document.getElementById("status");
  let saved = { description: p.description || "", score: p.score ?? null, excluded: !!p.excluded };

  const showHint = () => {
    hint.innerHTML = p.suggestion && !desc.value
      ? `From file name: <button id="useSug" tabindex="-1">${esc(p.suggestion)}</button> <kbd>Tab</kbd>`
      : "";
    document.getElementById("useSug")?.addEventListener("click", () => { desc.value = p.suggestion; save(); showHint(); });
  };
  showHint();
  desc.addEventListener("input", showHint);

  async function save(changes = {}) {
    const body = { ...saved, description: desc.value.trim(), ...changes };
    if (JSON.stringify(body) === JSON.stringify(saved)) return true;
    try {
      const stored = await api(`/api/photos/${enc(player)}/${enc(p.file)}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      // The server may adopt an existing spelling ("reindeer" -> "Reindeer"); show what was stored.
      saved = { ...body, description: stored.description ?? body.description };
      if (document.activeElement !== desc && desc.value.trim() !== saved.description) { desc.value = saved.description; showHint(); }
      status.className = "status"; status.textContent = "Saved ✓";
      setTimeout(() => { if (status.textContent === "Saved ✓") status.textContent = ""; }, 1500);
      return true;
    } catch (err) {
      status.className = "status err"; status.textContent = "Not saved: " + err.message;
      return false;
    }
  }

  async function go(target) {
    const ok = await save();                 // always save, even on the last photo
    if (!target) {
      if (ok && target === next) { status.className = "status"; status.textContent = "Saved ✓ — last photo"; }
      return;
    }
    if (ok) location.hash = `#/p/${enc(player)}/${enc(target.file)}`;
  }

  // ---- Score row: one Tab stop; arrow keys move between 1–5 and ✕ ----
  const scoreBtns = [...document.querySelectorAll("#scores button")];
  const clearBtn = document.getElementById("clearBtn");
  const exclBtn = document.getElementById("exclBtn");
  const btnScore = b => (b.dataset.s === "" ? null : +b.dataset.s);
  const btnFor = n => scoreBtns.find(b => btnScore(b) === n);   // n == null -> ✕
  const rowStop = () => scoreBtns.find(b => b.tabIndex === 0);
  function rove(btn) { scoreBtns.forEach(b => (b.tabIndex = b === btn ? 0 : -1)); }
  rove(saved.score != null ? btnFor(saved.score) : scoreBtns[0]);
  scoreBtns.forEach(b => b.addEventListener("focus", () => rove(b)));

  // Sets the score and stays on this photo. Focus lands on that button, so Enter then moves on.
  async function setScore(n) {
    if (!(await save({ score: n }))) return false;
    scoreBtns.forEach(b => b.classList.toggle("on", n != null && btnScore(b) === n));
    clearBtn.classList.toggle("idle", n == null);
    btnFor(n).focus();
    return true;
  }

  async function toggleExclude() {
    if (await save({ excluded: !saved.excluded })) {
      const b = document.getElementById("exclBtn");
      b.classList.toggle("on", saved.excluded);
      b.textContent = saved.excluded ? "Excluded" : "Exclude photo";
      document.getElementById("stage").classList.toggle("excluded", saved.excluded);
      b.focus();
    }
  }

  document.getElementById("prevBtn").onclick = () => go(prev);
  document.getElementById("nextBtn").onclick = () => go(next);
  exclBtn.onclick = toggleExclude;
  clearBtn.onclick = () => setScore(null);
  scoreBtns.filter(b => b !== clearBtn).forEach(b =>
    // Mouse click or Space. (Enter never gets here: the key handler sets the score and moves on.)
    b.onclick = () => setScore(saved.score === btnScore(b) ? null : btnScore(b)));   // clicking the lit score again clears it
  desc.addEventListener("change", () => save());
  desc.addEventListener("blur", () => save());

  // Preload neighbours so arrowing through is instant.
  [prev, next].forEach(n => { if (n) new Image().src = n.url; });

  // Start typing straight away on photos that don't have a description yet.
  if (!p.description) desc.focus();

  keyHandler = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const focused = document.activeElement;
    const typing = focused === desc;
    const inScores = scoreBtns.includes(focused);
    if (e.key === "PageUp") { e.preventDefault(); go(prev); return; }
    if (e.key === "PageDown") { e.preventDefault(); go(next); return; }

    // Tab / Shift+Tab cycle: description -> score row -> Exclude -> description ...
    if (e.key === "Tab") {
      e.preventDefault();
      if (typing && !e.shiftKey && !desc.value && p.suggestion) { desc.value = p.suggestion; showHint(); return; }
      const stops = [desc, rowStop(), exclBtn];
      let at = stops.indexOf(inScores ? rowStop() : focused);
      at = at < 0 ? (e.shiftKey ? 0 : stops.length - 1) : at;   // from anywhere else: Tab -> description
      stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
      return;
    }

    if (typing) {
      // Enter: save and go on. A short wait lets a suggestion picked from the dropdown land in the box first.
      if (e.key === "Enter") { e.preventDefault(); setTimeout(() => go(next), 60); }
      else if (e.key === "Escape") { e.preventDefault(); desc.blur(); }
      return;
    }

    if (inScores) {
      const i = scoreBtns.indexOf(focused), last = scoreBtns.length - 1;
      const move = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: last }[e.key];
      if (move !== undefined) {
        e.preventDefault();
        scoreBtns[Math.max(0, Math.min(last, move))].focus();
        return;
      }
      if (e.key === "Enter") {                         // set the focused score (or clear), then next photo
        e.preventDefault();
        const n = btnScore(focused);
        (saved.score === n ? Promise.resolve(true) : setScore(n)).then(ok => { if (ok) go(next); });
        return;
      }
    }

    if (e.key === "Enter" && focused === exclBtn) { e.preventDefault(); go(next); return; }
    if (e.key === "Enter" && focused?.matches("#prevBtn, #nextBtn")) { e.preventDefault(); focused.click(); return; }

    const onControl = focused === exclBtn;            // arrows don't change photos while a control has focus
    if (e.key === "ArrowLeft") { e.preventDefault(); if (!onControl) go(prev); }
    else if (e.key === "ArrowRight") { e.preventDefault(); if (!onControl) go(next); }
    else if (/^[1-5]$/.test(e.key)) { e.preventDefault(); setScore(+e.key); }
    else if (e.key === "0" || e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); setScore(null); }
    else if (e.key === "x" || e.key === "X") toggleExclude();
    else if (e.key === "Enter") { e.preventDefault(); go(next); }
    else if (e.key === "d" || e.key === "D") { e.preventDefault(); desc.focus(); desc.select(); }
    else if (e.key === "Escape" && (inScores || onControl)) focused.blur();   // first Esc: let go of the control
    else if (e.key === "Escape") { save().then(ok => { if (ok) location.hash = `#/p/${enc(player)}`; }); }
  };
}

// ---- By description ----------------------------------------------------------
async function showDescriptions() {
  const descs = await api("/api/descriptions");
  document.title = "By description – Scavenger Hunt";
  view.innerHTML = `
    <h1>By description</h1>
    <p class="sub">${descs.length} descriptions so far. Highest score first; gold border marks the top score.</p>
    ${descs.map(d => {
      const top = Math.max(0, ...d.photos.map(p => p.score || 0));
      return `
        <section class="desc-block">
          <h2>${esc(d.description)} <small>${d.photos.length} photo${d.photos.length === 1 ? "" : "s"}</small></h2>
          <div class="strip">
            ${d.photos.map(p =>
              thumb(p.player, { ...p, description: p.player }, top && p.score === top ? "best" : "")).join("")}
          </div>
        </section>`;
    }).join("") || `<div class="empty">No descriptions entered yet. Open a player and start typing.</div>`}`;
}

// ---- Leaderboard -------------------------------------------------------------
async function showLeaderboard() {
  const rows = await api("/api/leaderboard");
  document.title = "Leaderboard – Scavenger Hunt";
  const best = rows.length ? rows[0].total : 0;
  view.innerHTML = `
    <h1>Leaderboard</h1>
    <p class="sub">Total = most-photos bonus + the sum of every photo's score.</p>
    <table class="board">
      <thead><tr>
        <th>#</th><th>Player</th><th class="num">Photos</th><th class="num">Judged</th>
        <th class="num">Most-photos bonus</th><th class="num">Photo scores</th><th class="num">Total</th>
      </tr></thead>
      <tbody>
        ${rows.map((r, i) => `
          <tr class="${r.total === best && best > 0 ? "lead" : ""}">
            <td>${i + 1}</td>
            <td><a href="#/p/${enc(r.player)}">${esc(r.player)}</a></td>
            <td class="num">${r.photoCount}</td>
            <td class="num">${r.judged}</td>
            <td class="num">${r.bonus ? "+" + r.bonus : "–"}</td>
            <td class="num">${r.scoreSum}</td>
            <td class="num total">${r.total}</td>
          </tr>`).join("")}
      </tbody>
    </table>
    <p class="note">Photos marked “Excluded” don't count toward the photo total or the score. If players tie for most photos, each gets the bonus.
      <br><a href="/api/export.csv">Download all judging as CSV</a></p>`;
}

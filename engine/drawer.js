// The project drawer: branches, commit graph, changes, error help and a command console.
const drawer = $("#drawer");
const COLORS = ["#8b5cf6","#22d3ee","#f472b6","#4ade80","#fbbf24","#60a5fa","#fb7185","#a3e635"];
const drafts = new Map(); // per project: title, description and unticked files
const consoles = new Map(); // per project: output and command history
const views = new Map(); // per project: last view, shown at once while a fresh one loads
let D = null; // the open project

const draft = path => drafts.get(path) || drafts.set(path, {title:"", body:"", off:new Set()}).get(path);
const term = path => consoles.get(path) || consoles.set(path, {text:"", offset:0, running:false, history:[], at:0, input:""}).get(path);

function openDrawer(r) {
  D = {path:r.path, name:r.name, view:null, limit:300, info:null, diff:null, diverged:false, busy:false, problem:null, retry:null,
    console:localStorageGet("console") === "1", filter:"", pane:null};
  if (views.has(r.path)) { D.view = views.get(r.path); D.stale = true; }
  renderDrawer();
  drawer.showModal();
  loadView();
  poll(D);
}
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

// every request carries what the user was looking at, so stale clicks are refused
function gitApi(name, git = {}) {
  const v = D.view;
  return api(name, {path:D.path, git:{branch:v ? v.branch : "", operation:v ? v.operation : "", ...git}});
}

async function loadView() {
  const mine = D;
  if (!mine) return;
  const d = await gitApi("git-view", {limit:mine.limit});
  if (D !== mine || !d) return;
  if (d.problem) { mine.problem = d.problem; mine.retry = null; return renderDrawer(); }
  const old = mine.view, now = d.view;
  if (mine.problemAt && mine.problemAt !== situation(now)) { mine.problem = null; mine.retry = null; mine.problemAt = null; }
  if (old && (old.branch !== now.branch || (old.commits[0] || {}).hash !== (now.commits[0] || {}).hash || old.operation !== now.operation)) mine.diverged = false;
  mine.view = now; mine.stale = false;
  views.set(mine.path, now);
  if (mine.diff && !mine.diff.hash && !mine.diff.keep) mine.diff = null; // may be out of date
  renderDrawer();
}

// where a problem happened; its fixes are only valid while this stays the same
const situation = v => v ? [v.branch, v.operation, v.head].join("|") : "";

// act runs one Git action, shows any problem with its fixes, then reloads.
async function act(name, git, retry) {
  const mine = D;
  if (!mine || mine.busy) return null;
  mine.busy = true; mine.problem = null; mine.problemAt = null; mine.diverged = false; renderDrawer();
  const d = await gitApi(name, git);
  mine.busy = false;
  if (D !== mine) return d;
  if (d && d.problem) { mine.problem = d.problem; mine.retry = retry || (() => act(name, git)); }
  if (d && d.diverged) mine.diverged = true;
  mine.info = null;
  await loadView();
  if (mine.problem) mine.problemAt = situation(mine.view);
  renderDrawer();
  loadGit(mine.path);
  poll(mine);
  return d;
}
const sync = op => act("git-sync", {op});
const branchOp = (op, ref = "", name = "") => act("git-branch", {op, ref, name});

async function doCommit(push) {
  const mine = D, dr = draft(mine.path), changed = () => JSON.stringify(mine.view.changes.map(c => c.path));
  // a retry sends exactly what was approved, and only if no file appeared or vanished since
  const payload = {op:dr.amend && !mine.view.operation ? "amend" : "", files:mine.view.changes.filter(c => !dr.off.has(c.path)).map(c => c.path), title:dr.title, body:dr.body, push};
  const seen = changed();
  if (!payload.title.trim()) return toast("write a commit title", true);
  const send = async () => {
    const again = () => {
      if (changed() !== seen) return toast("the files changed in the meantime, refresh and try again", true);
      return send();
    };
    const d = await act("git-commit", payload, again);
    if (d && d.risks) {
      const list = d.risks.map(r => r.path + " — " + T(r.why)).join("\n");
      if (D === mine && confirm(T("These files may contain secrets or are very large. Commit them anyway?") + "\n\n" + list)) { payload.confirmed = true; return again(); }
      return;
    }
    if (d && d.committed) {
      dr.title = ""; dr.body = ""; dr.amend = false; // unticked files stay unticked
      if (d.problem) mine.retry = () => sync("push");
      renderDrawer();
    }
  };
  return send();
}

async function applyFix(id) {
  const mine = D, at = mine.problemAt, retry = mine.retry;
  await loadView(); // drops the problem if the branch or commit changed since it happened
  if (D !== mine) return;
  if (!mine.problem || mine.problemAt !== at) return toast("the repository changed in the meantime, refresh and try again", true);
  const v = mine.view;
  mine.problem = null; mine.problemAt = null;
  switch (id) {
    case "pull": return sync("pull");
    case "publish": if (confirm(T("Publish {0} to {1}?", v.branch, v.publishTo))) return branchOp("publish"); return renderDrawer();
    case "track-pull": { const d = await branchOp("track-pull"); if (d && !d.problem && D === mine) await sync("pull"); return; }
    case "untrack": return branchOp("untrack");
    case "unlock": { if (!confirm(T("Remove the lock only if no other Git program is running. Continue?"))) return renderDrawer(); const d = await branchOp("unlock"); if (d && !d.problem && retry && D === mine) retry(); return; }
    case "stash-retry": { const d = await branchOp("stash"); if (d && !d.problem && retry && D === mine) retry(); return; }
    case "delete-force": if (mine.deleting && confirm(T("Delete {0}? A restore point is saved first.", mine.deleting.name))) return branchOp("delete-force", mine.deleting.full); return renderDrawer();
    case "signin": {
      renderDrawer();
      const r = S.repos.find(x => x.path === mine.path), account = (r && r.account) || S.default;
      if (!account) return toast("choose an account for this project or set a default first", true);
      toast("Finish signing in in your browser");
      if (await api("login", {id:account})) loadStatus();
    }
  }
}

async function showCommit(hash) {
  const mine = D, d = await gitApi("git-info", {hash});
  if (D !== mine || !d) return;
  D.info = d.info; D.diff = null; renderDrawer();
}
async function showDiff(file, hash = "") {
  const mine = D, d = await gitApi("git-diff", {file, hash});
  if (D !== mine || !d) return;
  D.diff = {file, hash, text:d.diff}; renderDrawer();
}

/* ---------- discard, undo, patch ---------- */
function discardFiles(changes) {
  if (!changes.length) return;
  const one = changes.length === 1;
  const text = !one ? T("Discard all {0} changed files? New files are deleted. You can bring them back with Undo until your next action.", changes.length)
    : changes[0].code === "?" || changes[0].code === "A" ? T("Delete the new file {0}? You can bring it back with Undo until your next action.", changes[0].path)
    : T("Discard the changes in {0}? You can bring them back with Undo until your next action.", changes[0].path);
  if (confirm(text)) act("git-discard", {files:changes.map(c => c.path)});
}
const UNDO = {commit:"Commit {0}", merge:"Merge of {0}", rebase:"Rebase onto {0}", pull:"Pull on {0}", checkout:"Checkout of {0}", create:"New branch {0}",
  delete:"Deletion of branch {0}", "cherry-pick":"Cherry-pick of {0}", revert:"Revert of {0}", reset:"Reset to {0}", tag:"New tag {0}", restore:"Restore of saved files ({0})", ignore:"Ignore {0}", rename:"Rename to {0}", stash:"Stash of your changes", discard:"Discard of {0}", patch:"Patch {0}"};
const undoText = u => u.kind === "discard" && /^\d+$/.test(u.detail) ? T("Discard of {0} files", u.detail) : T(UNDO[u.kind] || u.kind, u.detail);
async function undoLast() {
  const mine = D, u = mine.view && mine.view.undo;
  if (!u || !confirm(T("Undo the last action: {0}?", undoText(u)))) return;
  const d = await act("git-undo", {ref:u.id});
  const dr = draft(mine.path);
  if (d && !d.problem && u.kind === "commit" && !dr.title) { dr.title = u.detail; if (D === mine) renderDrawer(); }
}
function choosePatch() {
  const mine = D, input = el("input", {type:"file", accept:".patch,.diff,text/x-diff,text/x-patch"});
  input.onchange = () => {
    const file = input.files[0];
    if (!file || D !== mine) return;
    if (file.size > 5 * 1024 * 1024) return toast("the patch is too large (5 MB at most)", true);
    const reader = new FileReader();
    reader.onload = () => applyPatch(mine, file.name, String(reader.result).split(",")[1] || "");
    reader.readAsDataURL(file);
  };
  input.click();
}
async function applyPatch(mine, name, patch) {
  const d = await act("git-patch", {op:"check", patch, name});
  if (!d || d.problem || D !== mine) return;
  const text = new TextDecoder().decode(Uint8Array.from(atob(patch), c => c.charCodeAt(0))).slice(0, 300000);
  showText(name + " — " + T("{0} files, nothing applied yet", d.files.length), text, [
    ["Apply this patch", async () => { closeText(); await act("git-patch", {op:"apply", patch, name}); }, "main"],
    ["Cancel", closeText]]);
}

/* ---------- right-click menus ---------- */
function closeMenu() { const m = drawer.querySelector(".menu"); if (m) m.remove(); }
function menu(event, items) {
  event.preventDefault(); event.stopPropagation();
  closeMenu();
  const box = el("div", {className:"menu", role:"menu"});
  for (const item of items) {
    if (!item) { if (box.lastChild && box.lastChild.tagName !== "HR") box.append(el("hr")); continue; }
    const [text, run, cls] = item;
    box.append(el("button", {textContent:text, className:cls || "", role:"menuitem", disabled:D.busy, onclick:() => { closeMenu(); run(); }}));
  }
  drawer.append(box);
  const area = drawer.getBoundingClientRect(), x = event.clientX || event.target.getBoundingClientRect().left, y = event.clientY || event.target.getBoundingClientRect().bottom;
  box.style.left = Math.max(0, Math.min(x - area.left, area.width - box.offsetWidth - 6)) + "px";
  box.style.top = Math.max(0, Math.min(y - area.top, area.height - box.offsetHeight - 6)) + "px";
  const first = box.querySelector("button"); if (first) first.focus();
}
const askName = (text, value = "") => (prompt(text, value) || "").trim();
function createFrom(ref, label) {
  const name = askName(T("Name of the new branch, starting from {0}:", label));
  if (name) branchOp("create", ref, name);
}
function copy(text) { navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast(text)); }

function refMenu(event, r) {
  const v = D.view, here = v.branch, busy = !!v.operation, items = [];
  if (!r.current && !busy) items.push([T("Checkout {0}", r.name), () => branchOp("checkout", r.full)]);
  if (!r.current && !busy && here) {
    items.push([T("Merge {0} into {1}", r.name, here), () => { if (confirm(T("Merge {0} into {1}? A restore point is saved first.", r.name, here))) branchOp("merge", r.full); }]);
    items.push([T("Rebase {0} onto {1}", here, r.name), () => { if (confirm(T("Rebase rewrites the commits of {0} on top of {1}. A restore point is saved first. Continue?", here, r.name))) branchOp("rebase", r.full); }]);
  }
  items.push(null);
  if (r.current && !busy) items.push([T("Pull"), () => sync("pull")], [T("Push"), () => sync("push")], null);
  if (!busy) items.push([T("Create branch from here..."), () => createFrom(r.full, r.name)]);
  if (r.kind === "local" && !busy) items.push([T("Rename..."), () => { const n = askName(T("New name for {0}:", r.name), r.name); if (n && n !== r.name) branchOp("rename", r.full, n); }]);
  if (r.kind === "local" && !r.current && !busy) items.push([T("Delete {0}", r.name), () => { if (confirm(T("Delete the branch {0}?", r.name))) { D.deleting = r; branchOp("delete", r.full); } }, "bad"]);
  items.push(...extraRefItems(r), null, [T("Copy name"), () => copy(r.name)]);
  menu(event, items);
}
function commitMenu(event, c) {
  const v = D.view, items = [], short = c.hash.slice(0, 7);
  const here = v.refs.filter(r => c.refs.some(x => x.replace("HEAD -> ", "").replace("tag: ", "") === r.full));
  for (const r of here) if (!r.current) items.push([T("Checkout {0}", r.name), () => branchOp("checkout", r.full)]);
  if (!v.operation) {
    items.push([T("Create branch from here..."), () => createFrom(c.hash, short)]);
    items.push([T("Checkout this commit"), () => { if (confirm(T("This leaves your branch (detached HEAD). Continue?"))) branchOp("checkout", c.hash); }]);
    if (v.branch) items.push(null,
      [T("Merge {0} into {1}", short, v.branch), () => { if (confirm(T("Merge {0} into {1}? A restore point is saved first.", short, v.branch))) branchOp("merge", c.hash); }],
      [T("Rebase {0} onto {1}", v.branch, short), () => { if (confirm(T("Rebase rewrites the commits of {0} on top of {1}. A restore point is saved first. Continue?", v.branch, short))) branchOp("rebase", c.hash); }]);
  }
  items.push(...extraCommitItems(c), null, [T("Copy commit id"), () => copy(c.hash)]);
  menu(event, items);
}

/* ---------- left panel ---------- */
function refRow(r) {
  const row = el("button", {className:"refrow ltr" + (r.current ? " current" : ""), title:r.name + "\n" + T("Right-click for actions"),
    onclick:() => { const c = D.view.commits.find(c => c.refs.some(x => x.endsWith(r.full))); if (c) showCommit(c.hash); },
    oncontextmenu:e => refMenu(e, r), ondblclick:() => { if (!r.current && !D.view.operation) branchOp("checkout", r.full); }},
    el("span", {textContent:(r.current ? "✓ " : "") + r.name}), el("small", {textContent:r.track.replace("ahead ", "↑").replace("behind ", "↓").replace("gone", T("gone"))}));
  draggable(row, r);
  return el("div", {className:"refline"}, row, el("button", {className:"more", textContent:"⋯", ariaLabel:T("Actions for {0}", r.name), onclick:e => refMenu(e, r)}));
}
function sidebar() {
  const v = D.view, q = D.filter.toLowerCase();
  const group = (title, list, open = true) => el("details", {open}, el("summary", {textContent:`${T(title)} (${list.filter(x => x.tagName === "DIV").length})`}), ...list);
  const of = kind => v.refs.filter(r => r.kind === kind && r.name.toLowerCase().includes(q)).map(refRow);
  const stashes = v.stashes.map(stashRow);
  return [el("input", {value:D.filter, placeholder:T("Filter branches"), ariaLabel:T("Filter branches"), oninput:e => { D.filter = e.target.value; renderDrawer(); }}),
    button("+ New branch", () => createFrom("", v.branch || "HEAD")),
    group("Local", [...of("local"), button("Clean merged...", cleanMerged, "quiet")]), group("Remote", of("remote")), group("Tags", of("tag"), false), group("Stashes", stashes)];
}

/* ---------- graph ---------- */
const NS = "http://www.w3.org/2000/svg", ROW = 34, STEP = 22;
function svg(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids); return e;
}
const colX = col => 14 + col * STEP;
function graphCell(c, width) {
  const w = colX(width - 1) + 14, mid = ROW / 2, R = 8;
  const s = svg("svg", {width:w, height:ROW});
  for (const [from, to, half, color] of c.lines) {
    const a = colX(from), b = colX(to), dir = b > a ? 1 : -1;
    // straight rails with rounded corners
    const d = a === b ? `M${a} ${half ? mid : 0}V${half ? ROW : mid}`
      : half ? `M${a} ${mid}H${b - dir * R}Q${b} ${mid} ${b} ${mid + R}V${ROW}`
      : `M${a} 0V${mid - R}Q${a} ${mid} ${a + dir * R} ${mid}H${b}`;
    s.append(svg("path", {d, fill:"none", stroke:COLORS[color % COLORS.length], "stroke-width":2.5}));
  }
  const x = colX(c.col), color = COLORS[c.col % COLORS.length];
  if (c.parents.length > 1) s.append(svg("circle", {cx:x, cy:mid, r:5, fill:color}));
  else {
    const initials = c.author.split(/\s+/).map(p => p[0] || "").join("").slice(0, 2).toUpperCase();
    s.append(svg("circle", {cx:x, cy:mid, r:10.5, fill:"var(--card)", stroke:color, "stroke-width":2.5}));
    const label = svg("text", {x, y:mid + 3, "text-anchor":"middle", "font-size":8.5, "font-weight":700, fill:"var(--ink)"});
    label.textContent = initials;
    s.append(label);
    // the picture of a saved account, when the commit email is its email
    const p = S.profiles.find(p => p.email.toLowerCase() === c.email.toLowerCase());
    if (p) {
      const img = svg("image", {href:"/avatar?t=" + token + "&u=" + encodeURIComponent(p.username), x:x - 9, y:mid - 9, width:18, height:18, style:"clip-path:circle(50%)"});
      img.addEventListener("error", () => img.remove());
      s.append(img);
    }
  }
  return el("span", {className:"gcell"}, s);
}
function refChip(ref) {
  const head = ref.startsWith("HEAD -> ") || ref === "HEAD";
  const full = ref.replace("HEAD -> ", "").replace("tag: ", "");
  const r = D.view.refs.find(x => x.full === full);
  const kind = full.startsWith("refs/tags/") ? "tagref" : full.startsWith("refs/remotes/") ? "remote" : "";
  const icon = kind === "tagref" ? "🏷 " : kind === "remote" ? "☁ " : head ? "✓ " : "";
  const chip = el("span", {className:"ref " + kind + (head ? " head" : ""), textContent:icon + full.replace(/^refs\/(heads|remotes|tags)\//, ""), title:full});
  if (r) draggable(chip, r);
  if (r) { chip.oncontextmenu = e => refMenu(e, r); chip.ondblclick = e => { e.stopPropagation(); if (!r.current) branchOp("checkout", r.full); }; }
  return chip;
}
const when = iso => new Date(iso).toLocaleString(LANG, {dateStyle:"medium", timeStyle:"short"});

function graphPane() {
  const v = D.view, width = Math.min(Math.max(v.width, 1), 14);
  const gw = Math.max(colX(width - 1) + 14, 60);
  const head = el("div", {className:"commit ghead"}, el("span", {textContent:T("Branch / tag")}), el("span", {textContent:T("Graph")}),
    el("span", {textContent:T("Commit message")}), el("span", {className:"who2", textContent:T("Author")}), el("span", {className:"date", textContent:T("Date")}), el("span", {className:"sha", textContent:"SHA"}));
  const rows = [head];
  if (v.changes.length) rows.push(el("button", {className:"commit wip", onclick:() => { D.info = null; D.diff = null; renderDrawer(); }},
    el("span"), el("span", {className:"gcell"}, svg("svg", {width:gw, height:ROW}, svg("circle", {cx:14, cy:ROW / 2, r:9, fill:"none", stroke:"var(--hi)", "stroke-width":2, "stroke-dasharray":"3 3"}))),
    el("span", {className:"subject", textContent:"// WIP · " + T("Changes ({0})", v.changes.length)})));
  if (!v.commits.length) rows.push(el("div", {className:"mute pad", textContent:T("No commits yet.")}));
  for (const c of v.commits) {
    rows.push(el("button", {className:"commit" + (D.info && D.info.hash === c.hash ? " on" : "") + (c.refs.some(r => r.startsWith("HEAD")) ? " headrow" : ""),
      onclick:() => showCommit(c.hash), oncontextmenu:e => commitMenu(e, c)},
      el("span", {className:"labels"}, ...c.refs.map(refChip)),
      graphCell(c, width),
      el("span", {className:"subject", textContent:c.subject, dir:"auto", style:"border-color:" + COLORS[c.col % COLORS.length]}),
      el("span", {className:"mute who2", textContent:c.author}),
      el("span", {className:"mute date", dir:"auto", textContent:when(c.date)}),
      el("code", {className:"mute sha", textContent:c.hash.slice(0, 7)})));
  }
  if (v.more) rows.push(button("Load more commits", () => { D.limit += 300; loadView(); }));
  return [el("div", {className:"graph", style:"--gw:" + gw + "px"}, ...rows)];
}

function diffPane() {
  const lines = D.diff.text.split("\n").map(l => el("div", {
    className:l.startsWith("@@") ? "hunk" : /^(\+\+\+|---|diff |index )/.test(l) ? "meta" : l[0] === "+" ? "add" : l[0] === "-" ? "del" : "",
    textContent:l || " "}));
  return [el("div", {className:"diffhead"}, button(D.pane ? "Back" : "Back to graph", () => { D.diff = null; renderDrawer(); }), el("strong", {className:"ltr", textContent:D.diff.file}),
      ...(D.diff.actions || []).map(([text, run, cls]) => button(text, run, cls))),
    el("div", {className:"diff"}, ...(D.diff.text ? lines : [el("div", {textContent:T("No text changes to show.")})]))];
}

/* ---------- right panel ---------- */
const fileRow = (c, hash, box) => el("div", {className:"file"}, ...(box ? [box] : []),
  el("span", {className:"code c" + (c.code === "?" ? "A" : c.code), textContent:c.code === "?" ? "A" : c.code}),
  el("button", {className:"link ltr", textContent:c.orig ? c.orig + " → " + c.path : c.path, onclick:() => showDiff(c.path, hash)}));

function commitPanel() {
  const i = D.info, [title, ...rest] = i.message.split("\n");
  return [el("div", {className:"diffhead"}, button("Back to changes", () => { D.info = null; D.diff = null; renderDrawer(); }), el("code", {textContent:i.hash.slice(0, 10)})),
    el("h2", {textContent:title, dir:"auto"}), el("div", {className:"msg", textContent:rest.join("\n").trim(), dir:"auto"}),
    el("div", {className:"mute", textContent:i.author + " · " + when(i.date)}),
    el("h3", {textContent:T("Files ({0})", i.files.length)}), ...i.files.map(f => fileRow(f, i.hash))];
}

function changesPanel() {
  const v = D.view, dr = draft(D.path), merging = v.operation === "merge";
  const conflicts = v.changes.some(c => c.code === "U");
  const count = () => v.changes.filter(c => !dr.off.has(c.path)).length;
  const all = el("input", {type:"checkbox", ariaLabel:T("Select all files")});
  const amending = !!dr.amend && !!v.head && !v.operation;
  const commitBtn = button(amending ? "Change last commit" : "Commit", () => doCommit(false), "main"), pushBtn = button("Commit & push", () => doCommit(true));
  const amendBox = el("input", {type:"checkbox", checked:amending, disabled:!v.head || !!v.operation, onchange:e => startAmend(e.target, dr)});
  const refresh = () => {
    const n = count();
    all.checked = n > 0 && n === v.changes.length; all.indeterminate = n > 0 && n < v.changes.length; all.disabled = !v.changes.length;
    commitBtn.disabled = D.busy || conflicts || (!n && !merging && !amending) || (merging && n !== v.changes.length) || (!!v.operation && !merging);
    pushBtn.disabled = commitBtn.disabled || !v.branch;
  };
  const boxes = v.changes.map(c => {
    const box = el("input", {type:"checkbox", checked:!dr.off.has(c.path), ariaLabel:T("Include {0}", c.path)});
    box.onchange = () => { box.checked ? dr.off.delete(c.path) : dr.off.add(c.path); refresh(); };
    return [box, c];
  });
  all.onchange = () => boxes.forEach(([box, c]) => { box.checked = all.checked; all.checked ? dr.off.delete(c.path) : dr.off.add(c.path); refresh(); });
  const title = el("input", {value:dr.title, placeholder:T("Title"), ariaLabel:T("Title"), maxLength:200, dir:"auto", oninput:e => dr.title = e.target.value});
  const body = el("textarea", {value:dr.body, rows:4, placeholder:T("Description (optional)"), ariaLabel:T("Description (optional)"), dir:"auto", oninput:e => dr.body = e.target.value});
  refresh();
  const stash = button("Stash all...", stashAll); stash.disabled = D.busy || !v.changes.length || !!v.operation;
  const locked = D.busy || !!v.operation;
  const drop = button("Discard all", () => discardFiles(v.changes), "bad"); drop.disabled = locked || !v.changes.length;
  const patch = button("Apply patch...", choosePatch); patch.disabled = locked;
  const out = button("Export patch", () => exportPatch(D.name, {files:v.changes.filter(c => !dr.off.has(c.path)).map(c => c.path)})); out.disabled = !v.changes.length || conflicts;
  const row = (box, c) => {
    if (c.code === "U") return conflictRow(c);
    const r = fileRow(c, "", box), x = el("button", {className:"drop", textContent:"✕", title:T("Discard"), ariaLabel:T("Discard {0}", c.path), disabled:locked, onclick:() => discardFiles([c])});
    r.append(x);
    r.oncontextmenu = e => fileMenu(e, c);
    return r;
  };
  return [el("div", {className:"fileshead"}, el("label", {}, all, el("strong", {textContent:T("Changes ({0})", v.changes.length)}))),
    el("div", {className:"filetools"}, stash, drop, patch, out),
    el("div", {className:"files"}, ...(boxes.length ? boxes.map(([box, c]) => row(box, c)) : [el("div", {className:"mute pad", textContent:T("Nothing to commit.")})])),
    el("div", {className:"form"}, title, body, el("div", {className:"mute", textContent:T("A ticked file is committed whole.")}),
      el("label", {className:"check"}, amendBox, T("Amend the last commit (only if not pushed)")), el("div", {className:"row"}, commitBtn, pushBtn))];
}

/* ---------- banners and error help ---------- */
function banners() {
  const v = D.view, out = [], p = D.problem;
  const note = (text, ...actions) => out.push(el("div", {className:"banner"}, el("span", {textContent:text}), ...actions));
  if (p) out.push(el("div", {className:"problem", role:"alert"},
    el("div", {className:"row"}, el("strong", {textContent:"⚠ " + T(p.title)}), el("span", {textContent:T(p.help)})),
    el("div", {className:"row"}, ...p.fixes.map(f => button(f.label, () => applyFix(f.id), "main")),
      button("Open console", () => { toggleConsole(true); }), button("Copy report", copyReport), button("Dismiss", () => { D.problem = null; D.problemAt = null; renderDrawer(); })),
    ...(p.details ? [el("details", {}, el("summary", {textContent:T("Details from Git")}), el("pre", {className:"ltr", textContent:p.details}))] : [])));
  if (!v) return out;
  if (v.operation) {
    const left = v.changes.filter(c => c.code === "U").length;
    const cont = button("Continue", () => branchOp("continue"), "main"); cont.disabled = D.busy || left > 0;
    note(T("A {0} is in progress. Files still in conflict: {1}.", v.operation, left), cont,
      button("VS Code", () => api("open", {path:D.path, app:"code"})),
      button("Abort", () => { if (confirm(T("Abort the {0}? Work done to resolve conflicts will be lost.", v.operation))) sync("abort"); }));
  } else if (!v.branch) note(T("You are not on a branch. A commit made now is easy to lose."), button("+ New branch", () => createFrom("", "HEAD")));
  if (D.diverged) note(T("Your branch and the remote both have new commits. How should they be combined?"),
    button("Merge", () => { if (confirm(T("Merge the remote commits into your branch? A restore point is saved first."))) sync("pull-merge"); }, "main"),
    button("Rebase", () => { if (confirm(T("Rebase rewrites your local commits on top of the remote. A restore point is saved first. Continue?"))) sync("pull-rebase"); }),
    button("Cancel", () => { D.diverged = false; renderDrawer(); }));
  return out;
}

/* ---------- console ---------- */
function toggleConsole(open) {
  D.console = open === undefined ? !D.console : open;
  localStorageSet("console", D.console ? "1" : "0");
  renderDrawer();
  if (D.console) { const i = drawer.querySelector(".cin"); if (i) i.focus(); poll(D); }
}
function showOutput(mine, d) {
  const t = term(mine.path);
  const more = d.offset !== t.offset;
  t.text = (t.text + (more ? d.text : "")).slice(-200000);
  t.offset = d.offset;
  const changed = t.running !== d.running;
  t.running = d.running;
  const out = drawer.querySelector(".out");
  if (D === mine && out && more) { out.textContent = t.text; out.scrollTop = out.scrollHeight; }
  const stop = drawer.querySelector(".cstop"); if (D === mine && stop) stop.disabled = !t.running;
  return changed;
}
const polling = new Set();
async function poll(mine) {
  if (polling.has(mine)) return;
  polling.add(mine);
  try {
    for (;;) {
      const t = term(mine.path);
      const d = await api("git-output", {path:mine.path, git:{offset:t.offset}});
      if (D !== mine || !d) break;
      const wasRunning = t.running;
      showOutput(mine, d);
      if (!d.running) { if (wasRunning) { await loadView(); loadGit(mine.path); } break; }
      await new Promise(r => setTimeout(r, 400));
    }
  } finally { polling.delete(mine); }
}
async function runCommand(command) {
  const mine = D, t = term(mine.path);
  if (!command.trim()) return;
  if (t.running) return toast("a command is still running, wait or press Stop", true);
  t.history.push(command); t.at = t.history.length; t.input = "";
  const input = drawer.querySelector(".cin"); if (input) input.value = "";
  const d = await api("git-run", {path:mine.path, git:{command, offset:t.offset}});
  if (!d) return;
  showOutput(mine, {...d, running:true});
  poll(mine);
}
function consolePane() {
  const t = term(D.path);
  const input = el("input", {className:"cin ltr", value:t.input, placeholder:"git status", ariaLabel:T("Command"), spellcheck:false, autocomplete:"off",
    oninput:e => t.input = e.target.value,
    onkeydown:e => {
      if (e.key === "Enter") { e.preventDefault(); runCommand(e.target.value); }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        t.at = Math.max(0, Math.min(t.history.length, t.at + (e.key === "ArrowUp" ? -1 : 1)));
        e.target.value = t.input = t.history[t.at] || "";
      }
    }});
  const stop = button("Stop", () => api("git-stop", {path:D.path, git:{offset:t.offset}}), "cstop"); stop.disabled = !t.running;
  return el("div", {className:"console"},
    el("div", {className:"chead"}, el("strong", {textContent:T("Console")}), el("span", {className:"mute", textContent:T("Runs in this project folder. No keyboard prompts or full-screen programs.")}),
      el("span", {className:"push"}), button("Copy report", copyReport), button("External terminal", () => api("terminal", {path:D.path})),
      button("Clear output", () => { t.text = ""; renderDrawer(); }), button("Hide", () => toggleConsole(false))),
    el("pre", {className:"out ltr", textContent:t.text, tabIndex:0}),
    el("div", {className:"cline ltr"}, el("span", {textContent:"›"}), input, stop));
}

function undoButton() {
  const v = D.view, u = v && v.undo, b = button("↶ Undo", undoLast);
  b.disabled = D.busy || !u || !!v.operation;
  b.title = u ? undoText(u) : T("Nothing to undo");
  return b;
}

function renderDrawer() {
  if (!D) return;
  // keep scroll positions and the field being typed in across redraws
  const keep = [".gpane", ".files", ".side", ".refs", ".out"].map(s => [s, (drawer.querySelector(s) || {}).scrollTop]);
  const active = drawer.contains(document.activeElement) ? document.activeElement : null;
  const focused = active && active.getAttribute("aria-label"), caret = active && active.selectionStart;
  const v = D.view, toastBox = $("#toast");
  const top = (text, op) => { const b = button(text, () => sync(op)); b.disabled = D.busy || !v || (op !== "fetch" && (!!v.operation || !v.branch)); return b; };
  const head = el("div", {className:"dhead"},
    el("strong", {textContent:D.name}),
    el("span", {className:"tag ltr", textContent:v ? "⎇ " + (v.branch || T("detached")) : "…"}),
    el("span", {className:"tag ltr", hidden:!v || !v.upstream, textContent:v ? `↑${v.ahead} ↓${v.behind}` : ""}),
    el("span", {className:"mute", textContent:D.busy ? T("Working...") : D.stale ? T("Refreshing...") : ""}),
    el("span", {className:"push"}), ...extraButtons(), undoButton(), top("Fetch", "fetch"), top("Pull", "pull"), top("Push", "push"),
    button("Console", () => toggleConsole(), D.console ? "main" : ""),
    button("Refresh", loadView), button("Full width", () => drawer.classList.toggle("full")), button("Close", () => drawer.close()));
  const body = v ? el("div", {className:"dbody"},
    el("nav", {className:"refs"}, ...sidebar()),
    el("div", {className:"gpane"}, ...(D.diff ? diffPane() : D.pane ? paneView() : graphPane())),
    el("div", {className:"side"}, ...(D.info ? commitPanel() : changesPanel())))
    : el("div", {className:"mute pad dbody", textContent:D.problem ? "" : T("Loading...")});
  drawer.replaceChildren(head, el("div", {className:"notes"}, ...banners()), body, ...(D.console ? [consolePane()] : []), toastBox);
  for (const [s, y] of keep) { const e = drawer.querySelector(s); if (e) e.scrollTop = y === undefined ? e.scrollHeight : y; }
  if (focused) {
    const e = drawer.querySelector(`[aria-label="${CSS.escape(focused)}"]`);
    if (e) { e.focus(); if (caret != null && e.setSelectionRange) e.setSelectionRange(caret, caret); }
  }
}

drawer.addEventListener("click", e => { if (!e.target.closest(".menu,.more")) closeMenu(); });
drawer.addEventListener("cancel", e => { if (drawer.querySelector(".menu")) { e.preventDefault(); closeMenu(); } });
drawer.addEventListener("close", () => { const path = D && D.path; D = null; document.body.append($("#toast")); if (path) loadGit(path); });
window.addEventListener("focus", () => { if (D && !D.busy && !drawer.querySelector(".menu")) loadView(); }); // files may have changed elsewhere

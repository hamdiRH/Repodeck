// Drawer extras: saved copies, stashes, search, patches, history actions, conflicts and shortcuts.

// ask runs a read-only question; problems are shown like any other.
async function ask(op, extra = {}) {
  const mine = D, d = await gitApi("git-query", {op, ...extra});
  if (D !== mine || !d) return null;
  if (d.problem) { mine.problem = d.problem; mine.problemAt = situation(mine.view); mine.retry = null; renderDrawer(); return null; }
  return d;
}
const gitDo = (op, extra = {}) => act("git-do", {op, ...extra});
const showText = (title, text, actions = []) => { D.diff = {file:title, text, keep:true, actions}; renderDrawer(); };
const closeText = () => { D.diff = null; renderDrawer(); };
function download(name, base64) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const a = el("a", {download:name, href:URL.createObjectURL(new Blob([bytes], {type:"text/x-diff"}))});
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(T("Saved {0} to your Downloads folder", name));
}
const fileName = text => (text.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "changes") + ".patch";
async function exportPatch(name, extra) {
  const d = await ask("export", extra);
  if (d) download(fileName(name), d.patch);
}

/* ---------- header ---------- */
function extraButtons() {
  const v = D.view;
  const pr = button("Pull request", () => api("open", {path:D.path, app:"pr"}));
  pr.disabled = !v || !v.upstream;
  return [button("Search", () => { D.diff = null; D.pane = D.pane && D.pane.type === "search" ? null : {type:"search", by:"message", text:"", found:null}; renderDrawer(); const i = drawer.querySelector(".sinput"); if (i) i.focus(); }),
    button("Saved copies", openSaved), pr];
}

/* ---------- panes shown in place of the graph ---------- */
async function openSaved() {
  if (D.pane && D.pane.type === "saved" && !D.diff) { D.pane = null; return renderDrawer(); }
  const d = await ask("saved");
  if (d) { D.diff = null; D.pane = {type:"saved", list:d.saved}; renderDrawer(); }
}
async function savedAction(op, ref) {
  const d = await gitDo(op, {ref});
  if (d && !d.problem) { const s = await ask("saved"); if (s && D.pane && D.pane.type === "saved") { D.pane.list = s.saved; renderDrawer(); } }
}
function savedPane() {
  const rows = D.pane.list.map(s => {
    const title = s.kind === "files" ? (s.files ? s.files.join(", ") : T("Files saved by an older version")) : s.title;
    const restore = button("Restore", () => {
      const text = s.kind === "files" ? T("Put these files back as they were? The current ones are saved first.") + "\n\n" + (s.files || []).slice(0, 15).join("\n")
        : T("Create a new branch from this saved commit?");
      if (confirm(text)) savedAction("saved-restore", s.ref);
    });
    restore.disabled = D.busy || !s.usable;
    return el("div", {className:"item"},
      el("div", {className:"grow"}, el("strong", {textContent:T(s.kind === "files" ? "Files" : "Commit")}), " ", el("span", {className:"mute", textContent:s.when ? when(s.when) : ""}),
        el("div", {className:"ltr clipline", textContent:title, title})),
      button("View", async () => { const d = await ask("saved-show", {ref:s.ref}); if (d) showText(s.ref, d.diff); }), restore,
      button("Delete", () => { if (confirm(T("Delete this saved copy? It cannot be brought back."))) savedAction("saved-delete", s.ref); }, "bad"));
  });
  return [el("div", {className:"diffhead"}, button("Back to graph", () => { D.pane = null; renderDrawer(); }), el("strong", {textContent:T("Saved copies")}),
      button("Delete older than 30 days", () => { if (confirm(T("Delete every saved copy older than 30 days?"))) savedAction("saved-delete", ""); })),
    el("div", {className:"mute pad", textContent:T("Copies made before risky actions. They stay on this PC and can contain anything your files contained.")}),
    ...(rows.length ? rows : [el("div", {className:"mute pad", textContent:T("No saved copies yet.")})])];
}
async function runSearch() {
  const p = D.pane;
  if (!p || p.type !== "search" || !p.text.trim()) return;
  const d = await ask("search", {mode:p.by, name:p.text});
  if (d && D.pane === p) { p.found = d.found; renderDrawer(); }
}
function searchPane() {
  const p = D.pane;
  const by = el("select", {ariaLabel:T("Search in"), onchange:e => { p.by = e.target.value; runSearch(); }},
    ...[["message","Message"],["author","Author"],["file","File path"]].map(([v, t]) => new Option(T(t), v)));
  by.value = p.by;
  const input = el("input", {className:"sinput grow", value:p.text, placeholder:T("Search all commits"), ariaLabel:T("Search all commits"),
    oninput:e => p.text = e.target.value, onkeydown:e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } }});
  const rows = (p.found || []).map(f => el("button", {className:"item pick" + (D.info && D.info.hash === f.hash ? " on" : ""), onclick:() => showCommit(f.hash),
    oncontextmenu:e => commitMenu(e, {hash:f.hash, refs:[]})},
    el("span", {className:"grow clipline", textContent:f.subject, dir:"auto"}), el("span", {className:"mute", textContent:f.author + " · " + when(f.date)}), el("code", {className:"mute", textContent:f.hash.slice(0, 7)})));
  return [el("div", {className:"diffhead"}, button("Back to graph", () => { D.pane = null; renderDrawer(); }), by, input, button("Search", runSearch, "main")),
    ...(p.found && !rows.length ? [el("div", {className:"mute pad", textContent:T("No match.")})] : rows)];
}
const paneView = () => D.pane.type === "saved" ? savedPane() : searchPane();

/* ---------- stashes ---------- */
function stashRow(s) {
  const open = async () => {
    const d = await ask("stash-show", {hash:s.hash});
    if (d) showText(s.message, d.diff, [["Restore", () => { closeText(); branchOp("stash-pop", s.hash); }, "main"],
      ["Delete stash", () => { if (confirm(T("Delete this stash? A restore point is saved first."))) { closeText(); gitDo("stash-drop", {hash:s.hash}); } }, "bad"]]);
  };
  return el("div", {className:"refline"}, el("button", {className:"refrow ltr", title:s.message + "\n" + T("Click to see its content"), textContent:s.message, onclick:open}),
    el("button", {className:"more", textContent:T("Restore"), disabled:D.busy, onclick:() => { if (confirm(T("Restore this stash into your files?"))) branchOp("stash-pop", s.hash); }}));
}
function stashAll() {
  const name = prompt(T("Name this stash (optional):"), "");
  if (name !== null) gitDo("stash-save", {name});
}

/* ---------- history actions ---------- */
function extraCommitItems(c) {
  const v = D.view, short = c.hash.slice(0, 7), items = [null];
  if (!v.operation && v.branch) {
    items.push([T("Cherry-pick {0} onto {1}", short, v.branch), () => { if (confirm(T("Copy the changes of {0} onto {1}? A restore point is saved first.", short, v.branch))) gitDo("cherry-pick", {hash:c.hash}); }],
      [T("Revert {0}", short), () => { if (confirm(T("Add a new commit that cancels {0}?", short))) gitDo("revert", {hash:c.hash}); }],
      [T("Reset {0} to here (keep changes staged)", v.branch), () => { if (confirm(T("Move {0} to {1}? The changes of later commits stay staged. If those commits were pushed, a normal push will be refused.", v.branch, short))) gitDo("reset", {hash:c.hash, mode:"soft"}); }],
      [T("Reset {0} to here (update files)", v.branch), () => { if (confirm(T("Move {0} to {1} and update the files? Uncommitted work is never lost. If later commits were pushed, a normal push will be refused.", v.branch, short))) gitDo("reset", {hash:c.hash, mode:"keep"}); }, "bad"]);
  }
  items.push([T("Create tag here..."), () => { const name = askName(T("Name of the new tag:")); if (name) gitDo("tag", {hash:c.hash, name}); }],
    [T("Export as patch"), () => exportPatch(short, {hash:c.hash})]);
  return items;
}
function extraRefItems(r) {
  const items = [null];
  if (r.kind === "tag") items.push([T("Push tag {0}", r.name), () => gitDo("tag-push", {ref:r.full})],
    [T("Delete tag {0}", r.name), () => { if (confirm(T("Delete the tag {0} on this PC? A restore point is saved first.", r.name))) gitDo("tag-delete", {ref:r.full}); }, "bad"]);
  if (r.kind === "remote") items.push([T("Delete {0} on the server", r.name), () => {
    if (prompt(T("This deletes the branch for everyone. Type its name to confirm: {0}", r.name)) === r.name) gitDo("delete-remote", {ref:r.full, hash:r.hash});
  }, "bad"]);
  return items;
}
async function cleanMerged() {
  const d = await ask("merged");
  if (!d) return;
  if (!d.branches.length) return toast("No merged branches to delete");
  if (confirm(T("Delete these branches? All their commits are already in {0}.", D.view.branch || "HEAD") + "\n\n" + d.branches.join("\n"))) gitDo("delete-merged", {files:d.branches});
}

/* ---------- drag a branch onto a branch ---------- */
let dragged = null;
function draggable(node, r) {
  if (r.kind === "tag") return node;
  node.draggable = true;
  node.addEventListener("dragstart", e => { dragged = r; e.dataTransfer.setData("text/plain", r.name); });
  node.addEventListener("dragend", () => dragged = null);
  node.addEventListener("dragover", e => { if (dragged && dragged.full !== r.full) e.preventDefault(); });
  node.addEventListener("drop", e => {
    e.preventDefault(); e.stopPropagation();
    if (dragged && dragged.full !== r.full) dropMenu(e, dragged, r);
    dragged = null;
  });
  return node;
}
function dropMenu(event, from, onto) {
  const v = D.view;
  if (v.operation || !v.branch) return toast("switch to a branch first");
  const items = [];
  if (onto.current) items.push([T("Merge {0} into {1}", from.name, v.branch), () => { if (confirm(T("Merge {0} into {1}? A restore point is saved first.", from.name, v.branch))) branchOp("merge", from.full); }]);
  else if (from.current) items.push([T("Rebase {0} onto {1}", v.branch, onto.name), () => { if (confirm(T("Rebase rewrites the commits of {0} on top of {1}. A restore point is saved first. Continue?", v.branch, onto.name))) branchOp("rebase", onto.full); }]);
  else return toast("drop a branch onto your current branch to merge, or your current branch onto another to rebase");
  menu(event, items);
}

/* ---------- changed files ---------- */
function fileMenu(event, c) {
  const items = [[T("Show changes"), () => showDiff(c.path)]];
  if (c.code !== "U") items.push([T("Export as patch"), () => exportPatch(c.path.split("/").pop(), {files:[c.path]})]);
  if (c.code === "?") items.push([T("Add to .gitignore"), () => gitDo("ignore", {file:c.path})]);
  if (c.code !== "U" && !D.view.operation) items.push(null, [T("Discard"), () => discardFiles([c]), "bad"]);
  items.push(null, [T("Copy path"), () => copy(c.path)]);
  menu(event, items);
}
function conflictRow(c) {
  const rebase = D.view.operation === "rebase", stashed = !D.view.operation;
  const solve = async (mode, confirmed) => {
    const mine = D, d = await gitDo("resolve", {file:c.path, mode, confirmed});
    if (mode === "mark" && !confirmed && D === mine && d && d.problem && d.problem.title === "The file is not solved yet"
        && confirm(T("{0} still has lines that look like conflict markers. Mark it solved anyway?", c.path))) { mine.problem = null; await solve(mode, true); }
  };
  const take = (mode, text) => button(text, () => { if (confirm(T("Use this version for the whole file {0}? A copy of the current file is saved first.", c.path))) solve(mode); });
  return el("div", {className:"conflict"}, el("div", {className:"file"}, el("span", {className:"code cU", textContent:"U"}),
      el("button", {className:"link ltr", textContent:c.path, onclick:() => showDiff(c.path)})),
    el("div", {className:"filetools"}, take("mine", rebase ? "Keep my commit's version" : stashed ? "Keep my stashed version" : "Keep my version"),
      take("other", rebase ? "Keep the base version" : stashed ? "Keep the branch version" : "Keep their version"),
      button("Mark solved", () => solve("mark"), "main")));
}
async function startAmend(box, dr) {
  dr.amend = box.checked;
  if (dr.amend && D.view.head) {
    const d = await gitApi("git-info", {hash:D.view.head});
    if (d && d.info) {
      dr.draft = [dr.title, dr.body]; // comes back when the box is unticked
      const [title, ...rest] = d.info.message.split("\n"); dr.title = title; dr.body = rest.join("\n").trim();
    }
  } else if (dr.draft) { [dr.title, dr.body] = dr.draft; dr.draft = null; }
  renderDrawer();
}

/* ---------- report ---------- */
async function copyReport() {
  const p = D.problem;
  const d = await gitApi("git-query", {op:"report", body:p ? [p.title, p.help, p.details].join("\n") : ""});
  if (d && d.report) navigator.clipboard.writeText(d.report).then(() => toast("Report copied. Passwords and tokens are hidden, but read it before sharing"), () => showText("report.txt", d.report));
}

/* ---------- keyboard ---------- */
drawer.addEventListener("keydown", e => {
  if (!D || !D.view || D.busy) return;
  const typing = e.target.matches("input,textarea,select"), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key === "Enter" && e.target.closest(".form")) { e.preventDefault(); doCommit(false); }
  else if (e.key === "F5") { e.preventDefault(); loadView(); }
  else if (ctrl && e.key === "`") { e.preventDefault(); toggleConsole(); }
  else if (ctrl && e.key.toLowerCase() === "f" && !typing) { e.preventDefault(); D.pane = null; extraButtons()[0].click(); }
  else if (ctrl && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); undoLast(); }
});

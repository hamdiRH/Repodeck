// Main window extras: favourites, filters, fetch/pull all, About and account helpers.

/* ---------- account colour and private email ---------- */
const COLOR_NAMES = [["", "No colour"], ["#8b5cf6", "Purple"], ["#22d3ee", "Cyan"], ["#f472b6", "Pink"], ["#4ade80", "Green"], ["#fbbf24", "Amber"], ["#60a5fa", "Blue"], ["#fb7185", "Red"]];
function fillColors(selected) {
  const sel = $("#form").elements.color;
  sel.replaceChildren(...COLOR_NAMES.map(([v, n]) => new Option(T(n), v)));
  sel.value = selected || "";
}
$("#noreply").onclick = async e => {
  const f = $("#form").elements;
  if (!f.username.value.trim()) return toast("enter the GitHub username (not the email)", true);
  const d = await api("no-reply", {id:f.username.value.trim()}, e.target);
  if (d && d.email) f.email.value = d.email;
};

/* ---------- fetch and pull all ---------- */
const ROW_TEXT = row => { const m = row.text.match(/^(?:(\d+) to pull|pulled (\d+) commits)$/); return !m ? T(row.text) : m[1] ? T("{0} to pull", m[1]) : T("pulled {0} commits", m[2]); };
async function syncAll(mode, b) {
  const paths = visible().filter(r => !r.missing).map(r => r.path);
  if (!paths.length) return;
  if (mode === "pull" && !confirm(T("Pull {0} shown projects? Only projects with no local changes or commits are moved forward.", paths.length))) return;
  const label = b.textContent;
  b.textContent = T("Working...");
  $("#fetchall").disabled = $("#pullall").disabled = true;
  const d = await api("all-sync", {paths, app:mode});
  b.textContent = label;
  $("#fetchall").disabled = $("#pullall").disabled = false;
  if (!d) return;
  $("#syncrows").replaceChildren(...d.rows.map(r => el("tr", {}, el("td", {textContent:r.name, title:r.path}), el("td", {textContent:ROW_TEXT(r), className:r.bad ? "bad" : ""}))));
  $("#syncbox").showModal();
  loadGit();
}
$("#fetchall").onclick = e => syncAll("fetch", e.target);
$("#pullall").onclick = e => syncAll("pull", e.target);
$("#syncclose").onclick = () => $("#syncbox").close();

/* ---------- about ---------- */
$("#about").onclick = () => {
  $("#aversion").textContent = S.buildId || ("v" + (S.version || ""));
  $("#changes").replaceChildren(...CHANGES.map(([v, list]) => el("div", {}, el("strong", {textContent:v, className:"ltr"}), el("ul", {className:"ltr", dir:"ltr"}, ...list.map(x => el("li", {textContent:x}))))));
  $("#autostart").checked = !!S.autostart;
  $("#aboutbox").showModal();
};
$("#aboutclose").onclick = () => $("#aboutbox").close();
$("#autostart").onchange = async e => { if (!await api("autostart", {all:e.target.checked})) e.target.checked = !!S.autostart; };

$("#faccount").onchange = renderRepos;
$("#fstatus").onchange = renderRepos;
document.querySelectorAll("#syncbox,#aboutbox").forEach(d => d.addEventListener("close", () => document.body.append($("#toast"))));

const $ = id => document.getElementById(id);
const input = $("search"), toggle = $("toggle"), list = $("results"), statusText = $("status");
const drawer = $("drawer"), popup = $("popup");
let people = [], sha = null, loaded = false;
let owners = [], ownersSha = null;
let which = "names", showAll = false, editMode = false, busy = false, code = "";

async function request(options, target = which) {
  const res = await fetch("/api/friends" + (target === "names" ? "" : "?list=" + target), { cache: "no-store", ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Server error."), { status: res.status });
  return data;
}

async function load() {
  const wanted = which;
  loaded = false;
  people = [];
  list.replaceChildren();
  statusText.textContent = "Loading...";
  try {
    const data = await request();
    // The alias section also shows the aliases saved under names
    const named = wanted === "alias" ? await request(undefined, "names") : null;
    if (wanted !== which) return;
    ({ friends: people, sha } = data);
    if (named) ({ friends: owners, sha: ownersSha } = named);
    loaded = true;
    render();
  } catch (e) { statusText.textContent = e.message; }
}

// The code is asked once, then remembered until the page is refreshed
async function unlock() {
  if (code) return true;
  const typed = prompt("Enter the code");
  if (!typed) return false;
  try {
    await request({ method: "POST", headers: { "x-password": encodeURIComponent(typed) } });
    code = typed;
    return true;
  } catch (e) {
    alert(e.message);
    return false;
  }
}

async function commit(next, target = which) {
  if (busy) return false;
  if (!loaded) { statusText.textContent = "The list is not loaded. Refresh the page."; return false; }
  if (!await unlock()) return false;
  busy = true;
  statusText.textContent = "Saving...";
  try {
    const here = target === which;
    const data = await request({ method: "PUT",
      headers: { "Content-Type": "application/json", "x-password": encodeURIComponent(code) },
      body: JSON.stringify({ friends: next, sha: here ? sha : ownersSha }) }, target);
    if (here) ({ friends: people, sha } = data);
    else ({ friends: owners, sha: ownersSha } = data);
    render();
    return true;
  } catch (e) {
    if (e.status === 401) code = "";
    statusText.textContent = e.message;
    alert(e.message);
    return false;
  } finally { busy = false; }
}

// Ignore capitals, accents and extra spaces
const clean = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const label = p => p.owner ? p.alias : which !== "names" ? p.nicknames[0] || p.name : p.name || p.nicknames.join(" / ");

function make(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function button(text, action, className) {
  const b = make("button", text, className);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}
function open(...content) {
  popup.replaceChildren(...content);
  if (!popup.open) popup.showModal();
}

// Read only popup with every alias
function details(person) {
  const aliases = make("ul", "", "aliases");
  aliases.append(...person.nicknames.map(n => make("li", n)));
  open(make("h2", label(person)),
    person.nicknames.length ? aliases : make("p", "No alias yet."),
    button("Close", () => popup.close()));
}

// One box per alias of each name, then the aliases added on their own
function aliasItems() {
  const linked = owners.flatMap(owner => owner.nicknames.map((alias, i) => ({ alias, owner, i })));
  const taken = new Set(linked.map(item => clean(item.alias)));
  return [...linked, ...people.filter(p => !taken.has(clean(label(p))))];
}
// Change one alias inside its name (no value means delete)
function changeLinked({ owner, i }, value, name = owner.name) {
  const nicknames = owner.nicknames.flatMap((n, j) => j !== i ? [n] : value ? [value] : []);
  return commit(owners.map(o => o === owner ? { ...o, name, nicknames,
    checkedAliases: (o.checkedAliases || []).flatMap(a => a !== o.nicknames[i] ? [a] : value ? [value] : []) } : o), "names");
}

// Ticks: names keep "checked", linked aliases are listed in "checkedAliases"
const isTicked = item => item.owner ? (item.owner.checkedAliases || []).includes(item.alias) : !!item.checked;
async function tick(item) {
  let ok;
  if (item.owner) {
    const current = item.owner.checkedAliases || [];
    const checkedAliases = isTicked(item) ? current.filter(a => a !== item.alias) : [...current, item.alias];
    ok = await commit(owners.map(o => o === item.owner ? { ...o, checkedAliases } : o), "names");
  } else ok = await commit(people.map(p => p === item ? { ...p, checked: !p.checked } : p));
  if (ok) render();
}

// Alias section: one field only
function aliasEditor(item) {
  const field = make("input", "", "name");
  field.placeholder = "Alias";
  field.setAttribute("aria-label", "Alias");
  field.value = item ? label(item) : "";
  const error = make("p", "", "error");
  // A linked alias also shows the name it belongs to
  const ownerField = item && item.owner ? make("input", "", "name") : "";
  if (ownerField) {
    ownerField.placeholder = "Name";
    ownerField.setAttribute("aria-label", "Name");
    ownerField.value = item.owner.name;
  }
  const actions = make("div", "", "actions");
  actions.append(button("Save", async () => {
    const value = field.value.trim();
    if (!value) { error.textContent = "Enter an alias."; return; }
    if (item && item.owner) { if (await changeLinked(item, value, ownerField.value.trim())) popup.close(); return; }
    const entry = { name: "", nicknames: [value] };
    const next = item ? people.map(p => p === item ? { ...p, ...entry } : p) : [...people, entry];
    if (await commit(next)) popup.close();
  }), button("Cancel", () => popup.close(), "light"));
  open(make("h2", item ? "Edit alias" : "Add alias"), field, ownerField, error, actions);
}
const edit = item => which !== "names" ? aliasEditor(item) : editor(item);

async function remove(item) {
  const from = item.owner && item.owner.name ? " from " + item.owner.name : "";
  if (!confirm("Delete " + label(item) + from + "?")) return;
  if (item.owner) await changeLinked(item);
  else await commit(people.filter(p => p !== item));
}

// Same popup for adding (no person) and editing
function editor(person) {
  const name = make("input", "", "name");
  name.placeholder = "Name";
  name.setAttribute("aria-label", "Name");
  name.value = person ? person.name : "";
  const rows = make("div");
  const error = make("p", "", "error");
  const addRow = value => {
    const row = make("div", "", "row");
    const field = make("input");
    field.placeholder = "Alias";
    field.setAttribute("aria-label", "Alias");
    field.value = value;
    const remove = button("×", () => row.remove(), "remove");
    remove.setAttribute("aria-label", "Delete alias");
    row.append(field, remove);
    rows.append(row);
    return field;
  };
  (person && person.nicknames.length ? person.nicknames : [""]).forEach(addRow);

  const save = async () => {
    const entry = { name: name.value.trim(),
      nicknames: [...rows.querySelectorAll("input")].map(f => f.value.trim()).filter(Boolean) };
    if (!entry.name && !entry.nicknames.length) { error.textContent = "Enter a name or an alias."; return; }
    const next = person ? people.map(p => p === person ? { ...p, ...entry } : p) : [...people, entry];
    if (await commit(next)) popup.close();
  };
  const actions = make("div", "", "actions");
  actions.append(button("Save", save));
  actions.append(button("Cancel", () => popup.close(), "light"));
  open(make("h2", person ? "Edit" : "Add"), name, rows,
    button("+ Add alias", () => addRow("").focus(), "light"), error, actions);
}

function render() {
  if (!loaded) return;
  const query = clean(input.value);
  let matches = [];
  const items = which === "alias" ? aliasItems() : people;
  const words = p => p.owner ? [p.alias, p.owner.name] : [p.name, ...p.nicknames];
  if (query) matches = items.filter(p => words(p).some(v => clean(v).includes(query)));
  else if (showAll) matches = [...items];
  matches.sort((a, b) => label(a).localeCompare(label(b), "ar", { numeric: true }));
  list.replaceChildren(...matches.map(person => {
    const li = make("li");
    const card = button("", () => editMode ? edit(person) : which === "names" && details(person), "card");
    if (which === "names") {
      const count = make("span", String(person.nicknames.length), "count");
      count.title = "Number of aliases";
      card.append(count);
    }
    card.append(make("span", label(person)));
    if (person.owner && person.owner.name) card.append(make("small", person.owner.name, "owner"));
    const box = button(isTicked(person) ? "✓" : "", () => tick(person), "tick");
    box.disabled = !editMode;
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", isTicked(person));
    box.setAttribute("aria-label", "Check " + label(person));
    const wrap = make("div", "", "wrap");
    wrap.append(card, box);
    li.append(wrap);
    if (editMode) {
      const x = button("×", () => remove(person), "remove danger");
      x.setAttribute("aria-label", "Delete " + label(person));
      li.append(x);
    }
    return li;
  }));
  $("intro").hidden = showAll || !!query;
  statusText.textContent = matches.length
    ? matches.length + " " + (which !== "names" ? (matches.length === 1 ? "alias" : "aliases") : (matches.length === 1 ? "family" : "families"))
    : query ? "No result." : showAll ? "The list is empty." : "";
}

function setView(all, edit = false) {
  showAll = all;
  editMode = edit;
  input.value = "";
  toggle.setAttribute("aria-pressed", all && !edit && which === "names");
  $("aliasToggle").setAttribute("aria-pressed", all && !edit && which === "alias");
  $("personToggle").setAttribute("aria-pressed", all && !edit && which === "person");
  render();
}

input.addEventListener("input", render);
async function openList(name) {
  const hide = showAll && !editMode && which === name;
  const change = which !== name || !loaded;
  which = name;
  setView(!hide);
  if (change) { loaded = false; await load(); }
}
toggle.addEventListener("click", () => openList("names"));
$("aliasToggle").addEventListener("click", () => openList("alias"));
$("personToggle").addEventListener("click", () => openList("person"));
$("addToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (await unlock()) edit();
});
$("editToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (await unlock()) setView(true, true);
});

load();

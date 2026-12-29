const $ = id => document.getElementById(id);
const input = $("search"), toggle = $("toggle"), list = $("results"), statusText = $("status");
const drawer = $("drawer"), popup = $("popup");
let people = [], sha = null, loaded = false;
let which = "names", showAll = false, editMode = false, busy = false, code = "";

async function request(options) {
  const res = await fetch("/api/friends" + (which === "alias" ? "?list=alias" : ""), { cache: "no-store", ...options });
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
    if (wanted !== which) return;
    ({ friends: people, sha } = data);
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

async function commit(next) {
  if (busy) return false;
  if (!loaded) { statusText.textContent = "The list is not loaded. Refresh the page."; return false; }
  if (!await unlock()) return false;
  busy = true;
  statusText.textContent = "Saving...";
  try {
    ({ friends: people, sha } = await request({ method: "PUT",
      headers: { "Content-Type": "application/json", "x-password": encodeURIComponent(code) },
      body: JSON.stringify({ friends: next, sha }) }));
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
const label = p => which === "alias" ? p.nicknames[0] || p.name : p.name || p.nicknames.join(" / ");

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

// Alias section: one field only
function aliasEditor(item) {
  const field = make("input", "", "name");
  field.placeholder = "Alias";
  field.setAttribute("aria-label", "Alias");
  field.value = item ? label(item) : "";
  const error = make("p", "", "error");
  const actions = make("div", "", "actions");
  actions.append(button("Save", async () => {
    const value = field.value.trim();
    if (!value) { error.textContent = "Enter an alias."; return; }
    const entry = { name: "", nicknames: [value] };
    const next = item ? people.map(p => p === item ? entry : p) : [...people, entry];
    if (await commit(next)) popup.close();
  }), button("Cancel", () => popup.close(), "light"));
  open(make("h2", item ? "Edit alias" : "Add alias"), field, error, actions);
}
const edit = item => which === "alias" ? aliasEditor(item) : editor(item);

async function remove(item) {
  if (confirm("Delete " + label(item) + "?")) await commit(people.filter(p => p !== item));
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
    const next = person ? people.map(p => p === person ? entry : p) : [...people, entry];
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
  if (query) matches = people.filter(p => [p.name, ...p.nicknames].some(v => clean(v).includes(query)));
  else if (showAll) matches = [...people];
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
    li.append(card);
    if (editMode) {
      const x = button("×", () => remove(person), "remove danger");
      x.setAttribute("aria-label", "Delete " + label(person));
      li.append(x);
    }
    return li;
  }));
  $("intro").hidden = showAll || !!query;
  statusText.textContent = matches.length
    ? matches.length + " " + (which === "alias" ? (matches.length === 1 ? "alias" : "aliases") : (matches.length === 1 ? "family" : "families"))
    : query ? "No result." : showAll ? "The list is empty." : "";
}

function setView(all, edit = false) {
  showAll = all;
  editMode = edit;
  input.value = "";
  toggle.setAttribute("aria-pressed", all && !edit && which === "names");
  $("aliasToggle").setAttribute("aria-pressed", all && !edit && which === "alias");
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
$("addToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (await unlock()) edit();
});
$("editToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (await unlock()) setView(true, true);
});

load();

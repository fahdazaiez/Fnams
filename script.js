const $ = id => document.getElementById(id);
const input = $("search"), toggle = $("toggle"), aliasToggle = $("aliasToggle"), list = $("results"), statusText = $("status");
const drawer = $("drawer"), form = $("addForm"), newName = $("newName"), newNicks = $("newNicks");
const EMPTY = "Saisissez un nom ou un surnom.";
let which = "familles", people = [], sha = null, loaded = false;
let showAll = false, editMode = false, editing = null, busy = false, code = "";

async function request(options) {
  const url = "/api/friends" + (which === "alias" ? "?list=alias" : "");
  const res = await fetch(url, { cache: "no-store", ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Erreur du serveur."), { status: res.status });
  return data;
}

async function load(name) {
  which = name;
  loaded = false;
  people = [];
  list.replaceChildren();
  statusText.textContent = "Chargement...";
  try {
    const data = await request();
    if (which !== name) return;
    people = data.friends;
    sha = data.sha;
    loaded = true;
    render();
  } catch (e) { statusText.textContent = e.message; }
}

// The code is asked once, then remembered until the page is refreshed
async function unlock() {
  if (code) return true;
  const typed = prompt("Entrez le code");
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
  if (!loaded) { statusText.textContent = "La liste n’est pas chargée. Actualisez la page."; return false; }
  if (!await unlock()) return false;
  busy = true;
  statusText.textContent = "Enregistrement...";
  try {
    ({ friends: people, sha } = await request({ method: "PUT",
      headers: { "Content-Type": "application/json", "x-password": encodeURIComponent(code) },
      body: JSON.stringify({ friends: next, sha }) }));
    editing = null;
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
const splitNicks = text => text.split(/[,،]/).map(n => n.trim()).filter(Boolean);
const label = f => f.name || f.nicknames.join(" / ");

function make(tag, text, type) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (type) el.type = type;
  return el;
}
function button(text, action) {
  const b = make("button", text, "button");
  b.addEventListener("click", action);
  return b;
}

function card(person) {
  const li = make("li");
  if (person === editing) {
    const name = make("input"), nicks = make("input");
    name.value = person.name;
    nicks.value = person.nicknames.join(", ");
    name.placeholder = "Nom";
    nicks.placeholder = "Surnoms";
    li.append(name, nicks,
      button("Enregistrer", () => {
        const n = name.value.trim(), k = splitNicks(nicks.value);
        if (!n && !k.length) { statusText.textContent = EMPTY; return; }
        commit(people.map(p => p === person ? { name: n, nicknames: k } : p));
      }),
      button("Annuler", () => { editing = null; render(); }));
    return li;
  }
  li.append(make("span", person.name), make("strong", person.nicknames.join(" / ")));
  if (editMode) {
    const row = make("div");
    row.append(
      button("Modifier", () => { editing = person; render(); }),
      button("Supprimer", () => {
        if (confirm("Supprimer « " + label(person) + " » ?")) commit(people.filter(p => p !== person));
      }));
    li.append(row);
  }
  return li;
}

function render() {
  if (!loaded) return;
  const query = clean(input.value);
  let matches = [];
  if (query) matches = people.filter(p => [p.name, ...p.nicknames].some(v => clean(v).includes(query)));
  else if (showAll) matches = [...people];
  matches.sort((a, b) => label(a).localeCompare(label(b), "ar", { numeric: true }));
  list.replaceChildren(...matches.map(card));
  $("intro").hidden = showAll || !!query || !form.hidden;
  const word = which === "alias" ? "alias" : matches.length === 1 ? "famille" : "familles";
  statusText.textContent = matches.length ? matches.length + " " + word
    : query ? "Aucun résultat." : showAll ? "La liste est vide." : "";
}

function setView(all, edit = false) {
  showAll = all;
  editMode = edit;
  editing = null;
  input.value = "";
  form.hidden = true;
  toggle.setAttribute("aria-pressed", all && which === "familles");
  aliasToggle.setAttribute("aria-pressed", all && which === "alias");
}

async function openList(name) {
  const hide = showAll && !editMode && which === name;
  const change = which !== name || !loaded;
  which = name;
  setView(!hide);
  if (change) await load(name); else render();
}

input.addEventListener("input", () => { editing = null; form.hidden = true; render(); });
toggle.addEventListener("click", () => openList("familles"));
aliasToggle.addEventListener("click", () => openList("alias"));
$("addToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (!await unlock()) return;
  setView(false);
  form.hidden = false;
  render();
  newName.focus();
});
$("editToggle").addEventListener("click", async () => {
  drawer.hidePopover();
  if (!await unlock()) return;
  setView(true, true);
  render();
});
$("cancelAdd").addEventListener("click", () => { form.reset(); form.hidden = true; render(); });
form.addEventListener("submit", async event => {
  event.preventDefault();
  const name = newName.value.trim(), nicknames = splitNicks(newNicks.value);
  if (!name && !nicknames.length) { statusText.textContent = EMPTY; return; }
  if (!await commit([...people, { name, nicknames }])) return;
  form.reset();
  setView(true);
  render();
});

load("familles");

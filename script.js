const $ = id => document.getElementById(id);
const input = $("search"), toggle = $("toggle"), list = $("results"), statusText = $("status");
const addToggle = $("addToggle"), form = $("addForm"), newName = $("newName"), newNicks = $("newNicks");
let showAll = false;
let editing = null;

// The list lives in friends.json on GitHub, through /api/friends
let people = [];
let sha = null;
let busy = false;

async function request(options) {
  const res = await fetch("/api/friends", { cache: "no-store", ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || "Server error. Open the site through Vercel."), { status: res.status });
  }
  return data;
}

async function load() {
  statusText.textContent = "Loading...";
  try {
    ({ friends: people, sha } = await request());
    render();
  } catch (e) { statusText.textContent = e.message; }
}

// Send the new list; the screen changes only if GitHub accepted it
// The code is asked once, then remembered until the page is refreshed
let code = "";
async function unlock() {
  if (code) return true;
  const typed = prompt("Enter the code");
  if (!typed) return false;
  try {
    await request({ method: "POST", headers: { "x-password": encodeURIComponent(typed) } });
    code = typed;
    return true;
  } catch (e) {
    if (e.status === 401) code = "";
    alert(e.status === 401 ? "Wrong code." : e.message);
    return false;
  }
}
async function commit(next) {
  if (busy) return false;
  if (!sha) { statusText.textContent = "The list is not loaded. Refresh the page."; return false; }
  if (!await unlock()) return false;
  busy = true;
  statusText.textContent = "Saving...";
  try {
    ({ friends: people, sha } = await request({ method: "PUT",
      headers: { "Content-Type": "application/json", "x-password": encodeURIComponent(code) },
      body: JSON.stringify({ friends: next, sha }) }));
    editing = null;
    render();
    return true;
  } catch (e) {
    statusText.textContent = e.message;
    alert(e.status === 401 ? "Wrong code. Nothing was saved." : e.message);
    return false;
  } finally { busy = false; }
}

// Ignore capitals, accents and extra spaces
const clean = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/\s+/g, " ").trim();
const splitNicks = text => text.split(",").map(n => n.trim()).filter(Boolean);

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

function card(friend) {
  const li = make("li");
  if (friend === editing) {
    const name = make("input"), nicks = make("input");
    name.value = friend.name;
    nicks.value = friend.nicknames.join(", ");
    name.setAttribute("aria-label", "Name");
    nicks.setAttribute("aria-label", "Nicknames");
    li.append(name, nicks,
      button("Save", () => {
        const n = name.value.trim(), k = splitNicks(nicks.value);
        if (!n || !k.length) { statusText.textContent = "Enter a name and at least one nickname."; return; }
        commit(people.map(f => f === friend ? { name: n, nicknames: k } : f));
      }),
      button("Cancel", () => { editing = null; render(); }));
    return li;
  }
  li.append(make("span", friend.name), make("strong", friend.nicknames.join(" / ")));
  if (showAll && !input.value) {
    const row = make("div");
    row.append(
      button("Edit", () => { editing = friend; render(); }),
      button("Delete", () => {
        if (!confirm("Delete " + friend.name + "?")) return;
        commit(people.filter(f => f !== friend));
      }));
    li.append(row);
  }
  return li;
}

function render() {
  const query = clean(input.value);
  let matches = [];
  if (query) matches = people.filter(f => [f.name, ...f.nicknames].some(v => clean(v).includes(query)));
  else if (showAll) matches = [...people];
  matches.sort((a, b) => a.name.localeCompare(b.name));
  list.replaceChildren(...matches.map(card));
  statusText.textContent = matches.length
    ? matches.length + (matches.length === 1 ? " friend" : " friends")
    : query ? "No friend found. Try another spelling." : showAll ? "Your list is empty." : "";
}

function setShowAll(value) {
  showAll = value;
  editing = null;
  input.value = "";
  document.body.classList.toggle("all", showAll);
  toggle.textContent = showAll ? "Hide all names" : "Show all names";
  toggle.setAttribute("aria-pressed", showAll);
}

input.addEventListener("input", () => { editing = null; render(); });
toggle.addEventListener("click", () => { $("menu").open = false; setShowAll(!showAll); render(); });
addToggle.addEventListener("click", async () => {
  $("menu").open = false;
  if (form.hidden && !await unlock()) return;
  form.hidden = !form.hidden;
  addToggle.setAttribute("aria-expanded", !form.hidden);
  if (!form.hidden) newName.focus();
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const name = newName.value.trim(), nicknames = splitNicks(newNicks.value);
  if (!name || !nicknames.length) { statusText.textContent = "Enter a name and at least one nickname."; return; }
  if (!await commit([...people, { name, nicknames }])) return;
  form.reset();
  form.hidden = true;
  addToggle.setAttribute("aria-expanded", false);
  setShowAll(true);
  render();
});

load();

// Close the menu when clicking outside it
document.addEventListener("click", e => { if (!$("menu").contains(e.target)) $("menu").open = false; });

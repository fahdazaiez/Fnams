const $ = id => document.getElementById(id);
const input = $("search"), toggle = $("toggle"), list = $("results"), statusText = $("status");
const addToggle = $("addToggle"), form = $("addForm"), newName = $("newName"), newNicks = $("newNicks");
let showAll = false;
let editing = null;

// The list lives in friends.json on GitHub, through /api/friends
let people = [];
let sha = null;
let password = "";
let busy = false;

async function request(options) {
  const res = await fetch("/api/friends", { cache: "no-store", ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) password = "";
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
function askCode(error = "") {
  const dialog = $("codeDialog");
  $("code").value = "";
  $("codeError").textContent = error;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise(done => dialog.addEventListener("close",
    () => done(dialog.returnValue === "ok" ? $("code").value : ""), { once: true }));
}

async function commit(next, alwaysAsk = false) {
  if (busy) return false;
  if (!sha) { statusText.textContent = "The list is not loaded. Refresh the page."; return false; }
  if (alwaysAsk) password = "";
  password = password || await askCode();
  if (!password) return false;
  busy = true;
  let retry = false;
  statusText.textContent = "Saving...";
  try {
    ({ friends: people, sha } = await request({ method: "PUT",
      headers: { "Content-Type": "application/json", "x-password": encodeURIComponent(password) },
      body: JSON.stringify({ friends: next, sha }) }));
    editing = null;
    render();
    return true;
  } catch (e) {
    statusText.textContent = e.message;
    if (e.status !== 401) return false;
    retry = true;
  } finally { busy = false; }
  if (retry) {
    password = await askCode("Wrong code, try again.");
    return password ? commit(next) : false;
  }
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
toggle.addEventListener("click", () => { setShowAll(!showAll); render(); });
addToggle.addEventListener("click", () => {
  form.hidden = !form.hidden;
  addToggle.setAttribute("aria-expanded", !form.hidden);
  if (!form.hidden) newName.focus();
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const name = newName.value.trim(), nicknames = splitNicks(newNicks.value);
  if (!name || !nicknames.length) { statusText.textContent = "Enter a name and at least one nickname."; return; }
  if (!await commit([...people, { name, nicknames }], true)) return;
  form.reset();
  form.hidden = true;
  addToggle.setAttribute("aria-expanded", false);
  setShowAll(true);
  render();
});

load();

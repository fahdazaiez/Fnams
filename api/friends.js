// Reads and writes friends.json in your GitHub repository
const crypto = require("crypto");
const hash = v => crypto.createHash("sha256").update(String(v)).digest();

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { GITHUB_TOKEN, GITHUB_REPO, ADMIN_PASSWORD, GITHUB_BRANCH = "main" } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPO || !ADMIN_PASSWORD)
    return res.status(500).json({ error: "Variables d’environnement manquantes dans Vercel." });

  // Two separate files: families and aliases
  const isAlias = !!(req.query && req.query.list === "alias");
  const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${isAlias ? "alias.json" : "friends.json"}`;
  const headers = { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "friends-site" };

  if (req.method === "GET") {
    const r = await fetch(`${url}?ref=${GITHUB_BRANCH}`, { headers, cache: "no-store" });
    // alias.json does not exist until the first save
    if (isAlias && r.status === 404)
      return res.status(200).json({ sha: null,
        friends: Array.from({ length: 50 }, (_, i) => ({ name: String(i + 1), nicknames: [] })) });
    if (!r.ok) return res.status(502).json({ error: "Lecture GitHub impossible (" + r.status + ")." });
    const file = await r.json();
    const friends = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
    return res.status(200).json({ friends, sha: file.sha });
  }

  // Checks the code before the add form opens
  if (req.method === "POST") {
    const code = decodeURIComponent(req.headers["x-password"] || "");
    if (!crypto.timingSafeEqual(hash(code), hash(ADMIN_PASSWORD)))
      return res.status(401).json({ error: "Code incorrect." });
    return res.status(200).json({ ok: true });
  }

  if (req.method === "PUT") {
    const password = decodeURIComponent(req.headers["x-password"] || "");
    if (!crypto.timingSafeEqual(hash(password), hash(ADMIN_PASSWORD)))
      return res.status(401).json({ error: "Code incorrect." });

    const { friends, sha } = req.body || {};
    const valid = Array.isArray(friends) && friends.every(f => f && typeof f.name === "string" &&
      Array.isArray(f.nicknames) && f.nicknames.every(n => typeof n === "string"));
    if (!valid || (!sha && !isAlias)) return res.status(400).json({ error: "Données invalides." });

    const content = Buffer.from(JSON.stringify(friends, null, 2) + "\n").toString("base64");
    const r = await fetch(url, { method: "PUT", headers,
      body: JSON.stringify({ message: "Update friends list", content, sha: sha || undefined, branch: GITHUB_BRANCH }) });
    if (r.status === 409) return res.status(409).json({ error: "La liste a changé. Actualisez la page et réessayez." });
    if (!r.ok) return res.status(502).json({ error: "Enregistrement GitHub impossible (" + r.status + ")." });
    const data = await r.json();
    return res.status(200).json({ friends, sha: data.content.sha });
  }

  res.status(405).json({ error: "Méthode non autorisée." });
};

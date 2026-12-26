// Reads and writes friends.json in your GitHub repository
const crypto = require("crypto");
const hash = v => crypto.createHash("sha256").update(String(v)).digest();

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { GITHUB_TOKEN, GITHUB_REPO, ADMIN_PASSWORD, GITHUB_BRANCH = "main" } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPO || !ADMIN_PASSWORD)
    return res.status(500).json({ error: "Missing environment variables in Vercel." });

  const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/friends.json`;
  const headers = { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "friends-site" };

  if (req.method === "GET") {
    const r = await fetch(`${url}?ref=${GITHUB_BRANCH}`, { headers, cache: "no-store" });
    if (!r.ok) return res.status(502).json({ error: "GitHub read failed (" + r.status + ")." });
    const file = await r.json();
    const friends = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
    return res.status(200).json({ friends, sha: file.sha });
  }

  if (req.method === "PUT") {
    const password = decodeURIComponent(req.headers["x-password"] || "");
    const admin = crypto.timingSafeEqual(hash(password), hash(ADMIN_PASSWORD));

    const { friends, sha } = req.body || {};
    const valid = Array.isArray(friends) && friends.every(f => f && typeof f.name === "string" &&
      Array.isArray(f.nicknames) && f.nicknames.every(n => typeof n === "string"));
    if (!valid || !sha) return res.status(400).json({ error: "Invalid data." });

    // Without the password, only one new friend can be added
    if (!admin) {
      const g = await fetch(`${url}?ref=${GITHUB_BRANCH}`, { headers, cache: "no-store" });
      if (!g.ok) return res.status(502).json({ error: "GitHub read failed (" + g.status + ")." });
      const file = await g.json();
      if (file.sha !== sha) return res.status(409).json({ error: "The list changed elsewhere. Reload and try again." });
      const old = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
      const added = friends[friends.length - 1];
      const onlyAdds = friends.length === old.length + 1 &&
        JSON.stringify(friends.slice(0, -1)) === JSON.stringify(old);
      if (!onlyAdds) return res.status(401).json({ error: "Wrong password." });
      if (JSON.stringify(added).length > 300) return res.status(400).json({ error: "Name or nicknames too long." });
    }

    const content = Buffer.from(JSON.stringify(friends, null, 2) + "\n").toString("base64");
    const r = await fetch(url, { method: "PUT", headers,
      body: JSON.stringify({ message: "Update friends list", content, sha, branch: GITHUB_BRANCH }) });
    if (r.status === 409) return res.status(409).json({ error: "The list changed elsewhere. Reload and try again." });
    if (!r.ok) return res.status(502).json({ error: "GitHub save failed (" + r.status + ")." });
    const data = await r.json();
    return res.status(200).json({ friends, sha: data.content.sha });
  }

  res.status(405).json({ error: "Method not allowed." });
};

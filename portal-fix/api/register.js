// POST /api/register
// Called by the browser after a successful client-side blob upload.
// Body: { filename, size, blobUrl }
// Writes the manifest entry and returns the portal entry object.

import { put, list } from "@vercel/blob";
import { randomBytes } from "crypto";

function genApiKey() {
  return "pk_" + randomBytes(18).toString("hex");
}

async function readManifest() {
  try {
    const { blobs } = await list({ prefix: "registry/" });
    const mb = blobs.find(b => b.pathname === "registry/manifest.json");
    if (!mb) return [];
    const res = await fetch(mb.url + "?t=" + Date.now());
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}

async function saveManifest(entries) {
  await put("registry/manifest.json", JSON.stringify(entries), {
    access: "public",
    addRandomSuffix: false,
    contentType: "application/json",
  });
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const adminKey = process.env.ADMIN_KEY;
  if (adminKey && req.headers["x-admin-key"] !== adminKey) {
    return res.status(401).json({ error: "Invalid admin key" });
  }

  try {
    const body = await new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", c => (raw += c));
      req.on("end", () => {
        try { resolve(JSON.parse(raw)); }
        catch { reject(new Error("Invalid JSON body")); }
      });
      req.on("error", reject);
    });

    const { filename, size, blobUrl } = body;
    if (!filename || !blobUrl) return res.status(400).json({ error: "Missing filename or blobUrl" });

    const apiKey = genApiKey();
    const entry = {
      id:          apiKey,
      filename,
      size:        size || 0,
      apiKey,
      blobUrl,
      downloadUrl: `${process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : ""}/api/download?key=${apiKey}`,
      uploadedAt:  new Date().toISOString(),
    };

    const manifest = await readManifest();
    manifest.push(entry);
    await saveManifest(manifest);

    return res.status(200).json({ ok: true, entry });
  } catch (err) {
    console.error("[register]", err);
    return res.status(500).json({ error: err.message });
  }
}

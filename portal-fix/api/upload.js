// POST /api/upload
import { put, list } from "@vercel/blob";
import { randomBytes } from "crypto";

export const config = { api: { bodyParser: false } };

function genApiKey() {
  return "pk_" + randomBytes(18).toString("hex");
}

async function parseFile(req) {
  return new Promise((resolve, reject) => {
    const ct = req.headers["content-type"] || "";
    const m  = ct.match(/boundary=([^\s;]+)/);
    if (!m) return reject(new Error("No multipart boundary"));
    const boundary = m[1];

    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const buf = Buffer.concat(chunks);
      const sep = Buffer.from("--" + boundary);
      let pos = 0;

      while (pos < buf.length) {
        const start = buf.indexOf(sep, pos);
        if (start === -1) break;
        pos = start + sep.length;
        if (buf[pos] === 45 && buf[pos + 1] === 45) break;
        pos += 2; // \r\n
        const headerEnd = buf.indexOf("\r\n\r\n", pos);
        if (headerEnd === -1) break;
        const headerStr = buf.slice(pos, headerEnd).toString();
        pos = headerEnd + 4;
        const nextSep = buf.indexOf(sep, pos);
        const bodyEnd = nextSep === -1 ? buf.length : nextSep - 2;
        const body    = buf.slice(pos, bodyEnd);
        pos = nextSep;

        const nameMatch = headerStr.match(/name="([^"]+)"/);
        const fileMatch = headerStr.match(/filename="([^"]+)"/);
        if (nameMatch?.[1] === "file" && fileMatch) {
          return resolve({ filename: fileMatch[1], data: body });
        }
      }
      reject(new Error("No file field found in multipart body"));
    });
    req.on("error", reject);
  });
}

async function readManifest() {
  try {
    const { blobs } = await list({ prefix: "registry/" });
    const mb = blobs.find(b => b.pathname === "registry/manifest.json");
    if (!mb) return [];
    const res = await fetch(mb.url + "?t=" + Date.now()); // bust cache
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
    const { filename, data } = await parseFile(req);

    const apiKey  = genApiKey();
    const blobKey = `files/${apiKey}/${filename}`;

    const blob = await put(blobKey, data, {
      access: "public",
      addRandomSuffix: false,
    });

    const entry = {
      id:          apiKey,
      filename,
      size:        data.length,
      apiKey,
      blobUrl:     blob.url,
      downloadUrl: `${process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : ""}/api/download?key=${apiKey}`,
      uploadedAt:  new Date().toISOString(),
    };

    const manifest = await readManifest();
    manifest.push(entry);
    await saveManifest(manifest);

    return res.status(200).json({ ok: true, entry });
  } catch (err) {
    console.error("[upload]", err);
    return res.status(500).json({ error: err.message });
  }
}

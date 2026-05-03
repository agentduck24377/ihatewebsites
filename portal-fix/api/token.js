// GET /api/token?filename=foo.zip
// Returns a client-upload token so the browser can PUT directly to Vercel Blob.
// Requires x-admin-key header.

import { handleUpload } from "@vercel/blob/client";

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();

  const adminKey = process.env.ADMIN_KEY;
  if (adminKey && req.headers["x-admin-key"] !== adminKey) {
    return res.status(401).json({ error: "Invalid admin key" });
  }

  try {
    // handleUpload manages the token handshake for client uploads
    const body = await new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", c => (raw += c));
      req.on("end", () => {
        try { resolve(raw ? JSON.parse(raw) : {}); }
        catch { resolve({}); }
      });
      req.on("error", reject);
    });

    const jsonResponse = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => ({
        access: "public",
        addRandomSuffix: false,
      }),
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        // Called by Vercel after upload — we don't need to do anything here
        // because the frontend calls /api/register to write the manifest entry
      },
    });

    return res.status(200).json(jsonResponse);
  } catch (err) {
    console.error("[token]", err);
    return res.status(500).json({ error: err.message });
  }
}

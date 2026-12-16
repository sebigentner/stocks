#!/usr/bin/env node

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchAllMarketData } from "./fetch-market-data.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8765);
const HOST = "127.0.0.1";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedPayload = null;
let cachedAt = 0;
let inFlightFetch = null;

async function getLiveMarketData(force = false) {
  const isFresh = cachedPayload && Date.now() - cachedAt < CACHE_TTL_MS;
  if (!force && isFresh) {
    return { payload: cachedPayload, cacheState: "HIT" };
  }
  if (!inFlightFetch) {
    inFlightFetch = fetchAllMarketData({ quiet: true })
      .then((payload) => {
        cachedPayload = payload;
        cachedAt = Date.now();
        return payload;
      })
      .finally(() => {
        inFlightFetch = null;
      });
  }
  const payload = await inFlightFetch;
  return { payload, cacheState: "MISS" };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const urlPath = reqUrl.pathname;

  if (urlPath === "/api/market-data") {
    try {
      const force = reqUrl.searchParams.get("force") === "1";
      const { payload, cacheState } = await getLiveMarketData(force);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Cache": cacheState,
      });
      res.end(JSON.stringify(payload));
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = resolve(ROOT, relPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`STOCKS live server listening on http://${HOST}:${PORT}/`);
});

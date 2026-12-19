// Tradera-proxy: realtidsbud utan att App Key någonsin når frontend.
//
// Frontend skickar annons-id:n + Firebase ID-token. Funktionen
// verifierar token (bara inloggade PokéScalperGang-användare), anropar
// Traderas API med App Id/Key ur Secret Manager och svarar bara med
// budfält — aldrig nycklar, aldrig hela annonsobjektet.
//
// Traderas API har ingen batch-endpoint för id:n och taket är
// 10 000 anrop/24 h per metod, så proxyn cachar per annons (10 s,
// delas mellan användare/instanser så långt minnet räcker), slår
// ihop samtidiga anrop för samma id, begränsar antal id:n per
// förfrågan och takt per användare, och pausar uppströms anrop en
// minut om Tradera svarar 429 (svarar då med cache om den finns).
"use strict";

const TRADERA = "https://api.tradera.com/v4";
const ALLOWED_ORIGINS = new Set([
  "https://robinwuolle-cpu.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);
const MAX_IDS = 12;
const CACHE_MS = 10 * 1000;
const RATE_LIMIT = 30;          // förfrågningar per användare och minut
const RATE_WINDOW_MS = 60 * 1000;
const UPSTREAM_CONCURRENCY = 5;
const COOLDOWN_MS = 60 * 1000;  // efter 429 från Tradera

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// Bara budfälten frontend behöver. Detaljobjektet använder
// totalBids, sökobjektet bidCount — acceptera båda.
function bidFields(item, now) {
  if (!item || typeof item !== "object") return null;
  const endDate = typeof item.endDate === "string" ? item.endDate : null;
  const ended = item.isEnded === true ||
    (endDate != null && new Date(endDate).getTime() <= now);
  const bidCount = num(item.totalBids) ?? num(item.bidCount);
  const winning = num(item.soldPrice) ?? num(item.finalPrice) ??
    num(item.winningBid) ?? num(item.maxBid) ?? num(item.currentBid);
  return {
    // Sista/nuvarande bud = högsta lagda bud. nextBid är nästa
    // budsteg (över sista budet) och köp-nu är inget bud — de
    // används bara som pris att slå när inga bud finns OCH
    // auktionen pågår. Avslutad utan bud har inget slutpris:
    // utropspriset får aldrig visas som sålt (Robin 2026-12-19,
    // sista bud stämde ej).
    currentPriceSek: ended
      ? (bidCount ? winning : null)
      : winning ?? (bidCount ? null
          : num(item.nextBid) ?? num(item.openingBid) ??
            num(item.buyItNowPrice)),
    bidCount,
    nextBidSek: num(item.nextBid),
    buyItNowSek: num(item.buyItNowPrice),
    endDate,
    isEnded: ended,
  };
}

function createHandler(deps) {
  const fetchFn = deps.fetchFn;
  const verifyToken = deps.verifyToken;
  const getSecrets = deps.getSecrets;   // () => ({appId, appKey})
  const nowFn = deps.nowFn || Date.now;
  const cache = new Map();              // id -> {at, data}
  const inflight = new Map();           // id -> Promise
  const rate = new Map();               // uid -> [timestamps]
  let cooldownUntil = 0;
  let active = 0;
  const queue = [];

  function withSlot(fn) {
    return new Promise((resolve, reject) => {
      const run = () => {
        active++;
        fn().then(resolve, reject).finally(() => {
          active--;
          const next = queue.shift();
          if (next) next();
        });
      };
      if (active < UPSTREAM_CONCURRENCY) run();
      else queue.push(run);
    });
  }

  async function fetchItem(id) {
    const {appId, appKey} = getSecrets();
    const res = await withSlot(() => fetchFn(`${TRADERA}/items/${id}`, {
      headers: {
        "X-App-Id": String(appId || "").trim(),
        "X-App-Key": String(appKey || "").trim(),
        "Accept": "application/json",
        "User-Agent": "pokescalpergang realtime proxy",
      },
      signal: AbortSignal.timeout(8000),
    }));
    if (res.status === 429) {
      cooldownUntil = nowFn() + COOLDOWN_MS;
      const err = new Error("tradera-rate-limited");
      err.status = 429;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`tradera-${res.status}`);
      err.status = res.status;
      throw err;
    }
    return bidFields(await res.json(), nowFn());
  }

  function itemFor(id) {
    const hit = cache.get(id);
    if (hit && nowFn() - hit.at < CACHE_MS) return Promise.resolve(hit.data);
    if (inflight.has(id)) return inflight.get(id);
    if (nowFn() < cooldownUntil) {
      // Paus efter 429: hellre lite gammal cache än att hamra vidare.
      if (hit) return Promise.resolve(hit.data);
      return Promise.reject(Object.assign(
        new Error("tradera-rate-limited"), {status: 429}));
    }
    const p = fetchItem(id)
      .then(data => {
        if (data) cache.set(id, {at: nowFn(), data});
        return data;
      })
      .catch(err => {
        if (hit) return hit.data;   // stale cache slår fel i UI:t
        throw err;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  function rateOk(uid) {
    const now = nowFn();
    const stamps = (rate.get(uid) || []).filter(t => now - t < RATE_WINDOW_MS);
    if (stamps.length >= RATE_LIMIT) { rate.set(uid, stamps); return false; }
    stamps.push(now);
    rate.set(uid, stamps);
    return true;
  }

  return async function handler(req, res) {
    const origin = req.headers && req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
    }
    res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.set("Cache-Control", "no-store");
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "POST")
      return res.status(405).json({error: "method-not-allowed"});
    if (origin && !ALLOWED_ORIGINS.has(origin))
      return res.status(403).json({error: "origin-not-allowed"});

    const auth = (req.headers && req.headers.authorization) || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return res.status(401).json({error: "login-required"});
    let uid;
    try {
      uid = (await verifyToken(token)).uid;
    } catch {
      return res.status(401).json({error: "login-required"});
    }
    if (!uid || !rateOk(uid))
      return res.status(429).json({error: "too-many-requests"});

    const rawIds = req.body && Array.isArray(req.body.ids) ? req.body.ids : null;
    if (!rawIds) return res.status(400).json({error: "ids-required"});
    const ids = [...new Set(rawIds
      .map(v => Number(v))
      .filter(v => Number.isInteger(v) && v > 0))].slice(0, MAX_IDS);
    if (!ids.length) return res.status(400).json({error: "ids-required"});

    const items = {};
    const errors = {};
    await Promise.all(ids.map(async id => {
      try {
        const data = await itemFor(id);
        if (data) items[id] = data;
        else errors[id] = "empty";
      } catch (err) {
        errors[id] = err.status === 429 ? "rate-limited" : "upstream-error";
      }
    }));
    const status = Object.keys(items).length ? 200
      : Object.values(errors).includes("rate-limited") ? 503 : 502;
    return res.status(status).json({
      items, errors, fetchedAt: new Date(nowFn()).toISOString(),
    });
  };
}

module.exports = {createHandler, bidFields, MAX_IDS, CACHE_MS};

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {createHandler, bidFields} = require("./lib");

function mockRes() {
  return {
    statusCode: 200, body: null, headers: {},
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
  };
}
function req(body, headers = {}) {
  return {method: "POST", body,
    headers: {origin: "https://robinwuolle-cpu.github.io",
      authorization: "Bearer tok", ...headers}};
}
const okItem = {maxBid: 250, totalBids: 7, nextBid: 260,
  buyItNowPrice: null, endDate: "2999-01-01T00:00:00Z", secret: "x"};

test("bidFields plockar bara budfält", () => {
  const out = bidFields(okItem, Date.now());
  assert.deepEqual(out, {currentPriceSek: 250, bidCount: 7,
    nextBidSek: 260, buyItNowSek: null,
    endDate: "2999-01-01T00:00:00Z", isEnded: false});
});

test("avslutad utan bud får inget falskt slutpris", () => {
  const out = bidFields({totalBids: 0, nextBid: 100, openingBid: 90,
    buyItNowPrice: 500, endDate: "2020-01-01T00:00:00Z"}, Date.now());
  assert.equal(out.currentPriceSek, null);
  assert.equal(out.isEnded, true);
});

test("avslutad med bud ger vinnande bud som slutpris", () => {
  const out = bidFields({totalBids: 39, maxBid: 902, nextBid: 950,
    endDate: "2020-01-01T00:00:00Z"}, Date.now());
  assert.equal(out.currentPriceSek, 902);
  assert.equal(out.bidCount, 39);
});

test("pågående utan bud visar priset att slå", () => {
  const out = bidFields({totalBids: 0, nextBid: 100,
    endDate: "2999-01-01T00:00:00Z"}, Date.now());
  assert.equal(out.currentPriceSek, 100);
});

test("kräver inloggning och tillåten origin", async () => {
  const h = createHandler({fetchFn: async () => { throw new Error("no"); },
    verifyToken: async () => { throw new Error("bad"); },
    getSecrets: () => ({appId: "1", appKey: "k"})});
  let res = mockRes();
  await h(req({ids: [1]}), res);
  assert.equal(res.statusCode, 401);
  res = mockRes();
  await h(req({ids: [1]}, {origin: "https://evil.example"}), res);
  assert.equal(res.statusCode, 403);
});

test("hämtar, cachar och skickar nycklar bara uppströms", async () => {
  let calls = 0, seenHeaders = null;
  const h = createHandler({
    fetchFn: async (url, opts) => {
      calls++; seenHeaders = opts.headers;
      assert.match(url, /\/v4\/items\/123$/);
      return {ok: true, status: 200, json: async () => okItem};
    },
    verifyToken: async () => ({uid: "u1"}),
    getSecrets: () => ({appId: " 42 ", appKey: " hemlig "}),
  });
  let res = mockRes();
  await h(req({ids: [123, 123, "x", -1]}), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.items[123].currentPriceSek, 250);
  assert.equal(seenHeaders["X-App-Id"], "42");
  assert.equal(seenHeaders["X-App-Key"], "hemlig");
  assert.ok(!JSON.stringify(res.body).includes("hemlig"));
  res = mockRes();
  await h(req({ids: [123]}), res);   // cache: inget nytt anrop
  assert.equal(calls, 1);
  assert.equal(res.body.items[123].bidCount, 7);
});

test("429 uppströms ger 503 utan cache och pausar", async () => {
  let calls = 0;
  const h = createHandler({
    fetchFn: async () => { calls++; return {ok: false, status: 429}; },
    verifyToken: async () => ({uid: "u2"}),
    getSecrets: () => ({appId: "1", appKey: "k"}),
  });
  let res = mockRes();
  await h(req({ids: [9]}), res);
  assert.equal(res.statusCode, 503);
  res = mockRes();
  await h(req({ids: [10]}), res);    // cooldown: inget nytt anrop
  assert.equal(calls, 1);
  assert.equal(res.statusCode, 503);
});

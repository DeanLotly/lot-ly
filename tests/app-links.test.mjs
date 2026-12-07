import test from "node:test";
import assert from "node:assert/strict";
import { appLinksResponse, appleAppSiteAssociation, assetLinks, APPLE_TEAM_PLACEHOLDER, ANDROID_FINGERPRINT_PLACEHOLDER } from "../src/app-links.js";
import { appPathFromUrl, safePushLink } from "../frontend/src/native-links.js";

test("apple-app-site-association: placeholder until the team id is set, then the real app id; the API and assets never open the app", async () => {
  const res = appLinksResponse("/.well-known/apple-app-site-association", "GET", {});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/json");
  const j = await res.json();
  assert.deepEqual(j.applinks.details[0].appIDs, [`${APPLE_TEAM_PLACEHOLDER}.com.lotly.app`]);
  const comps = j.applinks.details[0].components;
  assert.deepEqual(comps[comps.length - 1], { "/": "/*" });
  for (const p of ["/api/*", "/assets/*", "/.well-known/*"]) assert.ok(comps.some((c) => c["/"] === p && c.exclude === true), p);
  // excludes come before the catch-all, because the first matching rule wins
  assert.ok(comps.findIndex((c) => c["/"] === "/api/*") < comps.findIndex((c) => c["/"] === "/*"));
  assert.deepEqual(appleAppSiteAssociation({ APPLE_TEAM_ID: " ABCDE12345 " }).applinks.details[0].appIDs, ["ABCDE12345.com.lotly.app"]);
});

test("assetlinks.json: placeholder fingerprint, or the configured ones (several allowed, upper-cased)", async () => {
  const j = await appLinksResponse("/.well-known/assetlinks.json", "GET", {}).json();
  assert.equal(j[0].target.package_name, "com.lotly.app");
  assert.deepEqual(j[0].target.sha256_cert_fingerprints, [ANDROID_FINGERPRINT_PLACEHOLDER]);
  assert.deepEqual(j[0].relation, ["delegate_permission/common.handle_all_urls"]);
  const two = assetLinks({ ANDROID_SHA256_FINGERPRINTS: "aa:bb, cc:dd ," });
  assert.deepEqual(two[0].target.sha256_cert_fingerprints, ["AA:BB", "CC:DD"]);
});

test("only GET/HEAD on exactly those two paths are served", () => {
  assert.equal(appLinksResponse("/.well-known/apple-app-site-association", "POST", {}), null);
  assert.equal(appLinksResponse("/.well-known/other", "GET", {}), null);
  assert.equal(appLinksResponse("/.well-known/assetlinks.json", "HEAD", {}).status, 200);
});

test("app: lot-ly.com links route inside the app, anything else is ignored", () => {
  assert.equal(appPathFromUrl("https://lot-ly.com/item/seed-yoga-mat?ref=x#top"), "/item/seed-yoga-mat?ref=x#top");
  assert.equal(appPathFromUrl("https://www.lot-ly.com/shop/priya"), "/shop/priya");
  assert.equal(appPathFromUrl("https://lot-ly.com"), "/");
  assert.equal(appPathFromUrl("https://evil.example/item/1"), null);
  assert.equal(appPathFromUrl("https://lot-ly.com.evil.example/item/1"), null);
  assert.equal(appPathFromUrl("http://lot-ly.com/item/1"), null);
  assert.equal(appPathFromUrl("javascript:alert(1)"), null);
  assert.equal(appPathFromUrl("not a url"), null);
});

test("app: a tapped notification only follows our own paths", () => {
  assert.equal(safePushLink("/account/orders"), "/account/orders");
  assert.equal(safePushLink("//evil.example/x"), null);
  assert.equal(safePushLink("https://evil.example"), null);
  assert.equal(safePushLink(undefined), null);
  assert.equal(safePushLink("/" + "a".repeat(400)), null);
});

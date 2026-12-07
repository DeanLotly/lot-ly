// Files that let iPhone and Android open lot-ly.com links in the Lot-ly app instead of the browser.
//   /.well-known/apple-app-site-association   (Universal Links; Apple fetches it with no redirects and wants application/json)
//   /.well-known/assetlinks.json              (Android App Links)
// Until the store accounts exist these carry placeholder values that match nothing, which is harmless. Set the real values
// as plain (non-secret) variables on the site Worker: APPLE_TEAM_ID, ANDROID_SHA256_FINGERPRINTS (comma separated).
export const APP_BUNDLE_ID = "com.lotly.app";
export const APPLE_TEAM_PLACEHOLDER = "REPLACE_WITH_APPLE_TEAM_ID";
export const ANDROID_FINGERPRINT_PLACEHOLDER = "00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00";

/** Pages that should never open the app: the API, build assets, machine-readable files. Everything else may. */
const EXCLUDED = ["/api/*", "/assets/*", "/.well-known/*", "/sitemap*", "/robots.txt", "/sw.js", "/manifest.json"];

const teamId = (env) => String((env && env.APPLE_TEAM_ID) || "").trim() || APPLE_TEAM_PLACEHOLDER;
const fingerprints = (env) => {
  const list = String((env && env.ANDROID_SHA256_FINGERPRINTS) || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return list.length ? list : [ANDROID_FINGERPRINT_PLACEHOLDER];
};

export const appleAppSiteAssociation = (env) => ({
  applinks: {
    details: [{
      appIDs: [`${teamId(env)}.${APP_BUNDLE_ID}`],
      components: [...EXCLUDED.map((p) => ({ "/": p, exclude: true })), { "/": "/*" }],
    }],
  },
  webcredentials: { apps: [`${teamId(env)}.${APP_BUNDLE_ID}`] },
});

export const assetLinks = (env) => [{
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name: APP_BUNDLE_ID, sha256_cert_fingerprints: fingerprints(env) },
}];

/** Returns a Response for the two files, or null for any other path. */
export const appLinksResponse = (path, method, env) => {
  if (method !== "GET" && method !== "HEAD") return null;
  let body = null;
  if (path === "/.well-known/apple-app-site-association") body = appleAppSiteAssociation(env);
  else if (path === "/.well-known/assetlinks.json") body = assetLinks(env);
  if (!body) return null;
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" },
  });
};

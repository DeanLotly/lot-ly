# Lot-ly for iPhone and Android

The apps are the Lot-ly web app (`frontend/`) wrapped with [Capacitor](https://capacitorjs.com). The pages are bundled inside
the app; every call goes to the live API at `https://lot-ly.com`. Fix a bug on the site and the app gets it with its next
release. This file is the plan for building, signing, publishing, and what Levi has to provide.

App id `com.lotly.app` · name `Lot-ly` · Capacitor config: `mobile/capacitor.config.json`

## 1. How it works, and why

| | Decision | Why |
|---|---|---|
| Pages | **Bundled in the app** (`webDir: ../frontend/dist`), not `server.url = https://lot-ly.com` | Apple rule 4.2 rejects apps that are "a website in a wrapper". A bundled app with native camera, share and push is judged as an app, launches without a white screen, and shows its own screen when offline. Loading the live site is the fallback if review pushes back the other way (see "Plan B" below). |
| API | `https://lot-ly.com/api/*` (the same API and the same WAF and rate limits as the site) | One backend. The app uses `IS_NATIVE` in `frontend/src/lib.jsx` to switch from the relative `/api` to the full address. Share links also use `https://lot-ly.com`, never `capacitor://localhost`. |
| Sign-in | **Bearer token in localStorage**, exactly as on the site | There are no cookies, so there is nothing for iOS (ITP) or Android WebView to block or partition. It works the same from every origin. |
| Origins | iOS app page origin is `capacitor://localhost`; Android is `https://localhost` | Both are now allowed: `api/src/auth.js` (CORS) and the Cloudflare rule "block scripted writes (no Origin)" in `scripts/cf-edge-rules.mjs`, which was applied to the live zone. Both already worked for reads. The origin can be faked by a script, so allowing these two adds no real risk. |
| Service worker | Not registered in the app (`frontend/src/pwa.jsx`) | The app ships its own files; a second cache would only get out of date. |

Verified from this box (7 Dec 2026): a preflight from `capacitor://localhost` and `https://localhost` gets the right
`Access-Control-Allow-Origin`; a POST with either origin reaches the API (a bad login returns 401, not the WAF's 403); a POST with no Origin or
`https://evil.example` still returns 403.

**Plan B (only if needed):** set `"server": { "url": "https://lot-ly.com" }` in `mobile/capacitor.config.json` and run `npx cap sync`.
Then the app is the live site in a native shell: no CORS, WAF or Turnstile questions, and web fixes appear instantly, but
review risk under 4.2 is higher and there is no offline screen. Turn on only if the bundled build hits a blocker.

### Things to finish in phase 2 (not blockers for building)

- **Turnstile on signup and password reset.** The bot check widget must allow the hostname `localhost` (Cloudflare dashboard → Turnstile → the Lot-ly widget → Hostname management → add `localhost`). Until then, signup inside the app may not get a token. Sign-in is not affected.
- **Push notifications** need a registration endpoint (`POST /api/push/register` storing the device token) and a sender in the cron (APNs and FCM). The plugin is installed; nothing sends yet.
- **Camera for listing photos**: the file input already offers "Take photo" on phones, which works in both WebViews. `@capacitor/camera` is installed for a nicer picker if wanted.
- **Universal Links and App Links** so a lot-ly.com link opens the app: needs `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` served from the site Worker, plus the app's team id and signing fingerprint.
- **Status bar and keyboard**: plugins are installed and configured; check the sell form and message composer on a real device.

## 2. What is in the repo

```
mobile/
  capacitor.config.json     app id, name, web folder, splash, status bar
  package.json              Capacitor packages (core, app, camera, share, push, splash, status bar, keyboard, haptics)
  scripts/setup-native.mjs  creates ios/ and android/, adds camera text, permissions, privacy manifest, icons, then `cap sync`
  scripts/make-icons.py     draws placeholder icons and splash from the site's "L" mark (needs Pillow)
  native-overrides/PrivacyInfo.xcprivacy   Apple privacy manifest (no tracking, no collected-data types declared by the shell itself)
```

`ios/` and `android/` are not committed. They contain binary icons and are rebuilt from the script on every build, so a cloud build starts with
`cd mobile && npm ci && node scripts/setup-native.mjs`.

## 3. Build it

You need Node 22+. Nothing here needs a Mac except the final iOS build.

```
cd frontend && npm ci && npm run build          # the web app -> frontend/dist
cd ../mobile && npm ci
node scripts/setup-native.mjs                    # first time, and in CI; safe to re-run
npx cap sync                                     # after every frontend build
npx cap open ios        # Xcode (Mac only)
npx cap open android    # Android Studio (JDK 21 + Android SDK)
```

Apple requires builds made with **Xcode 26 or later (iOS 26 SDK)** since 28 April 2026. Google Play requires new apps and updates to **target
Android 16 (API 36)** since 31 August 2026. Capacitor 9 is installed; confirm in its release notes that it supports those versions and check `targetSdkVersion` in `mobile/android/variables.gradle` after `cap add`.

Tested here: `cap add ios`, `cap add android` and `cap sync` run clean on Linux. Not done here: an Android debug build (needs a JDK and the Android SDK,
about 1 GB) and anything that needs Xcode. The first cloud build is the first real compile.

## 4. Cloud builds

Ionic Appflow is being shut down (**all services end 31 December 2027**), and Expo EAS is for React Native, not Capacitor. Use
**Codemagic** (official Capacitor guide; signs and publishes to both stores; check its current free build minutes) or Capawesome Cloud / Bitrise. Sample
workflow: `mobile/codemagic.yaml.example` (copy to the repo root as `codemagic.yaml`; written from the docs, not yet run on a live account).

Codemagic setup, once:
1. Sign in at codemagic.io with GitHub and add `DeanLotly/lot-ly`.
2. Teams → Integrations: add an **App Store Connect API key** (Issuer ID, Key ID, `.p8` file) named `lotly_asc`.
3. Code signing identities: let Codemagic create the **iOS distribution certificate and App Store profile** for `com.lotly.app` through the API key, or upload your own.
4. Code signing identities → Android keystore: **generate one in Codemagic** (or upload) and name the reference `lotly_upload`. Back up the keystore and its passwords. Use Play App Signing so Google holds the real signing key.
5. Environment group `google_play`: `GCLOUD_SERVICE_ACCOUNT_CREDENTIALS` (a Play Console API service account).

Version numbers: set `MARKETING_VERSION` (1.0.0) and the build number from Codemagic's `$BUILD_NUMBER` / `PROJECT_BUILD_NUMBER` (the sample does).

Web-only fixes can ship without a store review if we add live updates later (Codemagic Patch, Capawesome Cloud or Capgo). Apple allows
updating the web layer; native changes always need a new build. Not needed for the first release.

## 5. Store listing checklist

**Both stores**
- App name `Lot-ly`; subtitle/short description from the tagline: "Your neighborhood market, online."
- Description (4000 chars max): buy and sell secondhand clothes, home goods and electronics; offers; Buyer Protection; messages; order tracking.
- Category: Shopping.
- Support URL `https://lot-ly.com/help`; marketing URL `https://lot-ly.com`; **privacy policy URL `https://lot-ly.com/privacy`**; terms `https://lot-ly.com/terms`.
- Age rating: 18+ is stated in our terms; the store questionnaires will land on 17+/Mature because of user-generated content and unrestricted web content. Answer honestly.
- Reviewer account: a real test login (create `appreview@…` with a few listings and an order) in the review notes. Apple and Google both fail apps they can't sign into.
- Contact: a monitored email and phone for the reviewers. Disputes stay in-app, but the stores need a contact in the listing.

**Apple App Store Connect**
- Icon: 1024×1024 PNG, opaque, no rounded corners (`make-icons.py` writes a placeholder; replace with final art).
- Screenshots: required sizes are 6.9" iPhone (1320×2868) and 13" iPad only if the app supports iPad (it does by default; either add iPad screenshots or set the app to iPhone-only in Xcode). Show: home, an item, messages, sell form, order tracking.
- **App Privacy ("nutrition labels")**, matching `/privacy`. Data linked to the user, not used for tracking: *Contact info* (name, email, address, phone if added), *User content* (photos, messages, listings, reviews, support messages), *Purchases* (order history), *Identifiers* (user id), *Usage data* (listing views, searches; first-party only). *Tracking: No.* No third-party advertising or analytics SDKs.
- Export compliance: answers "uses only standard HTTPS encryption"; `ITSAppUsesNonExemptEncryption=false` is already set.
- **Required by Apple for apps with user content (rule 1.2):** report content (exists), **block users (done)**, filter objectionable content (message scanning and prohibited-item checks exist), published contact info (support in the Help Center). Rule 5.1.1(v): **delete account in the app (done, Account → Settings → Security)**.
- Sign in with Apple is **not required**: Lot-ly only uses its own email and password. It becomes required if we ever add Google/Facebook sign-in.
- Payments (rule 3.1.1): physical goods sold between people are exempt from In-App Purchase. A future paid "shop upgrade" sold inside the iPhone app would need Apple's In-App Purchase (30%/15% cut) unless it's sold on the website only.
- Push notifications: an APNs auth key (`.p8`) from the Apple Developer account when push is built.

**Google Play Console**
- Icon 512×512; feature graphic 1024×500; at least 2 phone screenshots (16:9 or 9:16, 320–3840 px).
- **Data safety form**, matching `/privacy`: collected: personal info (name, email, address), photos, messages, purchase history, app activity (searches, views), device or other IDs (session id). Not shared with third parties for ads; data is encrypted in transit; **users can request deletion (in-app: Account → Settings → Security → Delete my account; also give a web URL for deletion requests: `https://lot-ly.com/help/account-safety/deleting-your-account`)**.
- Content rating questionnaire (IARC): user-generated content, in-app purchases of physical goods between users.
- Target audience 18+. Ads: none. Government/finance/health declarations: none.
- Payments policy: physical goods are exempt from Google Play Billing.
- App access: give reviewers the test login.

## 6. Review risks

1. **4.2 Minimum functionality / "web clip".** Mitigated by bundling the pages and by native camera, share and push. Add push before submitting; list those native features in the review notes.
2. **1.2 User-generated content.** Needs the report, block, filtering and contact items above. Block and delete-account were added for this release. Expect the reviewer to try Block on a profile and in a thread, and to look for Delete account.
3. **Prohibited items.** Firearms and ammunition are blocked at listing time; the store reviewers like to see that stated in the review notes and `/help/account-safety/prohibited-items`.
4. **Account sign-in wall.** Browsing works signed out; only buying, selling and messaging need an account, which is what Apple prefers (5.1.1).
5. **Payments.** Today checkout only records orders (card payments are off). A reviewer who "buys" something will see an order but no charge. Turn Stripe on before submitting, or say so in the notes; do not describe the app as taking real payments until it does.
6. **Sample listings.** The demo listings must come down before launch; stores reject apps that show fake items to real users.
7. **Legal pages.** Terms and Privacy are drafts nobody has reviewed. Have a lawyer read them; the stores link to them.
8. **Google closed test.** A *personal* Play account created after Nov 2023 must run a closed test with **12 testers for 14 days** before it can publish. An *organization* account (needs a D-U-N-S number) skips that.
9. **Android target API / Apple SDK** change every year; keep Capacitor updated each spring.

## 7. What Levi must provide

1. **Apple Developer Program** membership, $99/year, enrolled as an **organization** (Bonsai Ventures LLC) at developer.apple.com/programs/enroll. Organizations need a **D-U-N-S number** and a website; approval takes days to a couple of weeks.
2. **Google Play Console** account, $25 one time, as an **organization** (also needs the D-U-N-S number; this avoids the 12-tester, 14-day rule). Personal account works but adds that 14-day test.
3. **D-U-N-S number** for Bonsai Ventures LLC. Free from Dun & Bradstreet (check if it already has one first); can take up to 30 days. Do not pay a third party for it.
4. **Signing:**
   - iOS: an App Store Connect **API key** (Issuer ID, Key ID, `.p8`). Codemagic then creates the certificate and profile. Nothing else to export.
   - Android: an **upload keystore** (`.jks`/`.keystore`) with its alias and passwords. Easiest is to let Codemagic generate it; Levi must keep a backup. Enroll in **Play App Signing**.
   - Play Console API **service account JSON** for automatic uploads (optional; manual first upload works).
5. **Decisions:** the app icon and screenshots (or approve the placeholder "L" mark), a support email/phone for the store listing, and the reviewer test account.
6. **Later:** an APNs key (`.p8`) and a Firebase project (`google-services.json`) for push; Stripe keys before real payments.

Send keys as files through the secure upload, never in chat. Nothing in this repo contains a secret: `mobile/.gitignore` excludes keystores, `.p12` and provisioning profiles.

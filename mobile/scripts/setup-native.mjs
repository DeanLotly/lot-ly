#!/usr/bin/env node
// Creates the iOS and Android projects and applies Lot-ly's settings. The generated ios/ and android/ folders are not
// committed (they hold binary icons and are rebuilt from this script), so every cloud build runs this first:
//   cd mobile && npm ci && node scripts/setup-native.mjs
// It is safe to re-run. Needs Node 22+, and Python 3 with Pillow for the placeholder icons (pip install pillow).
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' })
const edit = (file, fn) => { const p = path.join(root, file); const s = readFileSync(p, 'utf8'); const out = fn(s); if (out !== s) writeFileSync(p, out) }

// 1. The web app, then the two platforms.
if (!existsSync(path.join(root, '../frontend/dist/index.html'))) run('npm run build:web')
for (const platform of ['ios', 'android']) if (!existsSync(path.join(root, platform))) run(`npx cap add ${platform}`)

// 2. iOS: camera and photo explanations Apple requires, export-compliance answer, privacy manifest.
edit('ios/App/App/Info.plist', (s) => s.includes('NSCameraUsageDescription') ? s : s.replace('\t<key>LSRequiresIPhoneOS</key>', `\t<key>ITSAppUsesNonExemptEncryption</key>
\t<false/>
\t<key>NSCameraUsageDescription</key>
\t<string>Lot-ly uses the camera so you can take photos of the items you sell.</string>
\t<key>NSPhotoLibraryUsageDescription</key>
\t<string>Lot-ly uses your photos so you can add pictures to your listings and messages.</string>
\t<key>NSPhotoLibraryAddUsageDescription</key>
\t<string>Lot-ly can save photos to your library when you ask it to.</string>
\t<key>LSRequiresIPhoneOS</key>`))
copyFileSync(path.join(root, 'native-overrides/PrivacyInfo.xcprivacy'), path.join(root, 'ios/App/App/PrivacyInfo.xcprivacy'))
// Universal Links (lot-ly.com opens the app) and push notifications. Both capabilities must also be switched on for the
// App ID in the Apple Developer portal (docs/MOBILE.md). aps-environment is production; Xcode swaps it for debug signing.
writeFileSync(path.join(root, 'ios/App/App/App.entitlements'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>production</string>
\t<key>com.apple.developer.associated-domains</key>
\t<array>
\t\t<string>applinks:lot-ly.com</string>
\t\t<string>applinks:www.lot-ly.com</string>
\t</array>
</dict>
</plist>
`)
edit('ios/App/App.xcodeproj/project.pbxproj', (s) => s.includes('CODE_SIGN_ENTITLEMENTS') ? s : s.replace(/(\t+)(PRODUCT_BUNDLE_IDENTIFIER = com\.lotly\.app;)/g, '$1CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n$1$2'))
console.log('NOTE: add ios/App/App/PrivacyInfo.xcprivacy to the App target in Xcode once (Copy Bundle Resources), or let Codemagic do it with the xcode-project step in docs/MOBILE.md.')

// 3. Android: camera and notification permissions (camera is optional so tablets without one can still install).
edit('android/app/src/main/AndroidManifest.xml', (s) => s.includes('android.permission.CAMERA') ? s : s.replace('    <uses-permission android:name="android.permission.INTERNET" />', `    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />`))

// Links to lot-ly.com open the app (Android App Links; needs /.well-known/assetlinks.json on the site, see docs/MOBILE.md).
edit('android/app/src/main/AndroidManifest.xml', (s) => s.includes('android:autoVerify') ? s : s.replace(`                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>`, `                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="lot-ly.com" />
                <data android:scheme="https" android:host="www.lot-ly.com" />
            </intent-filter>`))

// 4. Icons, then copy the built web app and plugins into both projects.
run('python3 scripts/make-icons.py')
run('npx cap sync')
console.log('Native projects are ready. Open them with: npx cap open ios   /   npx cap open android')

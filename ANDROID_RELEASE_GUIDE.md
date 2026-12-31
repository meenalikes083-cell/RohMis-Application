# RohMis Application — Signed Release APK Guide

RohMis Application is already a **native Android app** built with Kotlin, Jetpack Compose, Firebase Auth/Firestore, and LiveKit Android SDK — no Capacitor wrapper is needed.

## Package ID (`applicationId`)
The app is currently registered in `app/google-services.json` as **`com.aistudio.mehfil.rugevk`**. Do **not** change `applicationId` before registering the new package ID in Firebase — doing so breaks Google Sign-In and Firebase access.

To switch to `com.rohmis.application` safely:
1. In **Firebase Console → Project Settings → Add app → Android**, register `com.rohmis.application` along with your release keystore **SHA-1** and **SHA-256** fingerprints.
2. Download the updated `google-services.json` and replace `app/google-services.json`.
3. Only then update `applicationId = "com.rohmis.application"` in `app/build.gradle.kts`.

## Option A: Build from AI Studio
1. Configure `LIVEKIT_URL`, `LIVEKIT_TOKEN_URL`, and `ECONOMY_API_URL` in the AI Studio **Secrets** panel once your `backend/token-server` is deployed.
2. Open the AI Studio **Settings / Export** menu and generate the **APK** (for direct sharing) or **AAB** (for Google Play).

## Option B: Build a Signed Release APK Locally

### 1. Generate a release upload keystore (one time)
```bash
keytool -genkeypair -v \
  -keystore my-upload-key.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```
Keep `my-upload-key.jks` and its passwords secret and backed up. **Never commit the keystore to git.**

### 2. Add the release SHA-1 & SHA-256 to Firebase
Google Sign-In requires your release signing fingerprint in Firebase Console:
```bash
keytool -list -v -keystore my-upload-key.jks -alias upload
```
Add both **SHA-1** and **SHA-256** under **Firebase Console → Project Settings → Your Android app (`com.aistudio.mehfil.rugevk`) → Add fingerprint**, then download the updated `google-services.json` if prompted.

### 3. Build the signed APK
```bash
KEYSTORE_PATH="$(pwd)/my-upload-key.jks" \
STORE_PASSWORD="YOUR_STORE_PASSWORD" \
KEY_PASSWORD="YOUR_KEY_PASSWORD" \
./gradlew :app:assembleRelease
```
The signed APK will be created at:
```
app/build/outputs/apk/release/app-release.apk
```

### 4. Install & share with friends
- Transfer `app-release.apk` to an Android phone (Android 7.0 / API 24 or newer).
- Tap the APK file and enable **Install unknown apps** for your file manager/browser if prompted.
- Grant **Microphone** permission when unmuting inside a LiveKit voice room.

## Option C: Free GitHub Actions Signed APK Build
A ready-to-use workflow is included at `.github/workflows/android-release.yml`.

1. Push this project to a GitHub repository.
2. Encode your upload keystore as base64:
   - macOS/Linux: `base64 -w 0 my-upload-key.jks` (on macOS use `base64 -i my-upload-key.jks`)
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("my-upload-key.jks"))`
3. In **GitHub Repo → Settings → Secrets and variables → Actions**, add:
   - `ANDROID_KEYSTORE_BASE64` (required) — base64 output of `my-upload-key.jks`
   - `STORE_PASSWORD` (required) — keystore password
   - `KEY_PASSWORD` (required) — key password (alias must be `upload`)
   - `LIVEKIT_URL` (optional) — `wss://...`
   - `LIVEKIT_TOKEN_URL` (optional) — `https://.../getToken`
   - `ECONOMY_API_URL` (optional) — `https://...`
4. Open the **Actions** tab, run **Build Signed Release APK**, and download the `rohmis-application-release-apk` artifact containing `app-release.apk`.


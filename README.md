# NepseAI — NEPSE Portfolio, Live Data, Gemini AI & Price Alert App

Full-stack mobile application for tracking Nepal Stock Exchange (NEPSE) holdings, real-time net profit/loss (including NEPSE broker commission, SEBON fee, DP charge, and holding-period CGT), company news/events/announcements, Gemini AI buy/sell advice, and price-target push notifications.

## Project Structure

- `server/` — Node.js + TypeScript + Express + PostgreSQL (Prisma) backend, structured logging (`logs/app.log` & `logs/error.log`), NEPSE data/news aggregator, Gemini AI service (`@google/genai`), and background price-alert cron worker (`expo-server-sdk`).
- `mobile/` — Expo (React Native + TypeScript) Android/iOS mobile app with `eas.json` APK build profiles.
- `.github/workflows/` — GitHub Actions CI (`backend-ci.yml`) and SSH/PM2 CD (`backend-deploy.yml`).

---

## 1. Backend Setup & Logging (`server/`)

### Configure & Run
```bash
cd server
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL, JWT_SECRET, and optional GEMINI_API_KEY
npm install
npx prisma generate
npx prisma db push
npm run dev
```

For production with PM2 on your Node.js server:
```bash
npm run build
pm2 startOrReload ecosystem.config.cjs --update-env
```

### Structured Logs
Every HTTP request (with `X-Request-Id`, status, duration, userId), auth event, portfolio mutation, NEPSE live fetch/cache hit, Gemini AI run, and cron alert tick is logged:
- Console output: `[timestamp] [LEVEL] [scope] message {meta}`
- File logs (enabled by default): `server/logs/app.log` and `server/logs/error.log` (JSON lines; sensitive fields like `password`, `pin`, `token`, `geminiApiKey` are redacted).
- Control via `LOG_LEVEL=DEBUG|INFO|WARN|ERROR`, `LOG_TO_FILE=true|false`, `LOG_DIR=logs`.

---

## 2. Backend CI/CD (`.github/workflows/`)

- **`backend-ci.yml`**: Runs on every push/PR to `main`/`master` — installs `server/` & `mobile/`, runs `prisma generate`, `tsc`, `npm test`, and mobile `tsc --noEmit`.
- **`backend-deploy.yml`**: Runs on push to `main` touching `server/**` (or manual trigger) — verifies build & tests, then SSHes into your server to `git pull`, `npm ci`, `npx prisma db push`, `npm run build`, and reload PM2 (`nepseai-server`).

Add these **GitHub Repository Secrets** (`Settings → Secrets and variables → Actions`):
- `SERVER_HOST` — Server IP or domain
- `SERVER_USER` — SSH username (e.g. `ubuntu` or `root`)
- `SERVER_SSH_KEY` — Private SSH key matching `~/.ssh/authorized_keys` on your server
- `SERVER_PORT` — SSH port (optional, defaults to `22`)
- `SERVER_APP_DIR` — Full path to the cloned `NepseAI` repo on your server (e.g. `/var/www/NepseAI`)

---

## 3. Generating the Android APK (`mobile/`)

### Option A: Cloud APK via Expo EAS (Recommended, easiest)
1. Install EAS CLI & log in:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. Link project in `mobile/`:
   ```bash
   cd mobile
   eas init
   ```
3. Build an installable Android APK (`mobile/eas.json` already defines `preview` with `"buildType": "apk"`):
   ```bash
   eas build -p android --profile preview
   ```
4. Download the `.apk` link printed at the end and install it on your Android phone.

### Option B: Local Android APK Build (using Android Studio SDK)
```bash
cd mobile
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
# Output APK: android/app/build/outputs/apk/release/app-release.apk
```
*(Note: `expo-build-properties` is configured in `mobile/app.json` with `usesCleartextTraffic: true` so the APK can connect to both `http://YOUR_SERVER_IP:4000` and `https://yourdomain.com`.)*

---

## 4. Implementing Real Push Notifications on Android APK

1. **Create a Firebase Project**:
   - Go to [Firebase Console](https://console.firebase.google.com/) → Create project → Add an **Android app** with package name **`com.nepseai.app`** (matches `mobile/app.json`).
   - Download **`google-services.json`** and place it in `mobile/google-services.json`.
   - In `mobile/app.json` under `"android"`, add:
     ```json
     "googleServicesFile": "./google-services.json"
     ```
2. **Upload FCM V1 Credentials to Expo**:
   - In Firebase Console → **Project Settings → Service accounts → Generate new private key** (downloads a `.json` file).
   - Go to [expo.dev](https://expo.dev) → your `nepseai` project → **Credentials → Android → Service Credentials (FCM V1)** → upload that service account `.json` file (or run `eas credentials` → Android → Push Notifications).
3. **Rebuild the APK** (`eas build -p android --profile preview` or local Gradle build).
4. **Test End-to-End**:
   - Open the installed APK on your phone, log in, go to the **Alerts** tab (the app automatically requests Android `POST_NOTIFICATIONS` permission and registers your `ExponentPushToken[...]` with `POST /api/notifications/register-device`).
   - Tap **Test Push** or **Check Targets Now**.
   - On the server, `alertWorker` polls every minute during NEPSE hours (**Sun–Thu, 11:00–15:00 NST**; set `ENFORCE_MARKET_HOURS=false` in `server/.env` to test anytime) and pushes via `expo-server-sdk` when `LTP >= targetSellPrice`.

# Andrew & Dan · Habit Tracker

A simple, mobile-first habit tracker designed to be hosted free on **GitHub Pages** with zero build step.

## What's Inside

- **3 Tabs**:
  - **Welcome**: Quick landing screen with two buttons (**Andrew** and **Dan**), sync status, and a live head-to-head comparison (`Today`, `Week`, `Month`, `Qtr`, `Year`).
  - **Andrew**: Day-by-day logger for Runs, 50 Pushups a Day, and Daily Steps.
  - **Dan**: Day-by-day logger for Runs, 50 Pushups a Day, and Daily Steps.
- **Breakdowns**: Simple **Weekly**, **Monthly**, **Quarterly**, and **Yearly** summaries on each person's tab (tap any day or month tile to drill in).
- **Phone-to-Phone Sync Token**: Uses a private **GitHub Secret Gist** so both phones stay synced automatically with conflict-free per-day merging — no backend server needed.
- **Offline / Local-First**: Works immediately on one phone even before setting up sync, and includes manual JSON export/import backup.
- **Installable on Phones**: Supports *Add to Home Screen* on iOS Safari and Android Chrome.

---

## 1. Host on GitHub Pages

1. Create a new repository on GitHub (for example, `habit-tracker`).
2. Push this folder to GitHub:

   ```bash
   git remote add origin https://github.com/<YOUR-USERNAME>/habit-tracker.git
   git branch -M main
   git push -u origin main
   ```

3. On GitHub, open **Settings → Pages**.
4. Under **Build and deployment**:
   - **Source**: Deploy from a branch
   - **Branch**: `main` / `/ (root)`
   - Click **Save**.
5. After ~1 minute, your app will be live at:

   ```text
   https://<YOUR-USERNAME>.github.io/habit-tracker/
   ```

---

## 2. Set Up Phone-to-Phone Sync Token (One-Time)

1. On GitHub, go to **Settings → Developer settings → Personal access tokens**:
   - **Fine-grained token**: grant **Account permissions → Gists: Read and write** (no repository permissions needed).
   - **Or Classic token**: check only the **`gist`** scope.
2. Open the live app on the **first phone** → tap **Sync** → under *Or create a new Sync Token*, paste the GitHub token and tap **Create Shared Sync Token**.
   - The app creates a private Secret Gist (`andrew-dan-habit-tracker.json`) and generates a single shareable token starting with `HT1.`.
3. Send that `HT1.…` token privately to the **second phone**.
4. On the **second phone**, open the app → tap **Sync** → paste the `HT1.…` token → tap **Connect & Sync**.

> **Security note:** Never commit your Sync Token or GitHub token to the repository. Only share it privately between Andrew and Dan. It is stored solely in each phone's browser `localStorage`.

---

## 3. Add to Phone Home Screen

- **iPhone (Safari)**: Open the GitHub Pages URL → Share → **Add to Home Screen**.
- **Android (Chrome)**: Open the GitHub Pages URL → Menu (`⋮`) → **Add to Home screen** / **Install app**.

---

## Customizing Goals & Units

Tap the gear icon in the top-right corner to adjust daily step goals separately for **Andrew** and **Dan**, or switch run distance between **km** and **mi**. Changes sync across both phones automatically.

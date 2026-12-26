# ClassTrack – free attendance & fee tracker for teachers

Mark attendance, record fee payments, see who owes money, print receipts and monthly reports.
**100% free. No server, no database, no sign-up.** It runs in the browser and is hosted free on GitHub Pages.

Your students' records are saved **inside your own browser** (on your phone or computer). They are never uploaded to GitHub or anywhere else.

---

## Put it online in 5 minutes (any teacher can do this)

1. **Create a free GitHub account** at https://github.com/signup (skip if you have one).
2. Click **+ → New repository**. Name it `ClassTrack`, choose **Public**, tick **Add a README**, click **Create repository**.
3. In the repository click **Add file → Upload files**. Open the unzipped ClassTrack folder on your computer, select **everything inside it** (`index.html`, `sw.js`, `manifest.webmanifest`, `icon.svg`, and the `css` and `js` folders) and drag it into the browser. Click **Commit changes**.
   `index.html` must be at the top level of the repository, not inside another folder.
4. Go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and click **Save**.
5. Wait 1–2 minutes and refresh that page. It shows your link:
   `https://YOUR-USERNAME.github.io/ClassTrack/`
6. Open the link. Enter your name and school name (and an optional password). You are ready.

> If this repository already has older ClassTrack files (`server.js`, `package.json`, `.env`, `db.js`, `routes`…), **delete them** first. They are not needed any more, and `.env` should never be public.

### Put it on your phone like an app
Open your link in Chrome (Android) → ⋮ menu → **Add to Home screen** / **Install app**. On iPhone (Safari): **Share → Add to Home Screen**. After the first visit it also works without internet.

---

## Important: where your data lives
- Records are stored in **this browser on this device**. Use the same browser each time.
- Opening the link on another phone or computer starts empty. To move your data, use **Backup & Settings → Download backup** on the old device and **Restore from backup file** on the new one.
- Clearing browser data, “private/incognito” windows, or resetting the phone can erase records. **Download a backup every week or two** and keep the file in Google Drive or email. ClassTrack reminds you after 14 days.
- Several teachers can each use the same link; every teacher's data stays separate on their own device.

## What it does
- Classes with a monthly fee; students with roll no., guardian, phone, joining date
- Whole-class attendance on one screen (P / A / L), any date
- Fee payments (amount, date, month, mode) with automatic pending / advance balance
- Printable receipts (Print → *Save as PDF*)
- Dashboard: today's attendance, collected this month, total pending, low attendance
- Monthly attendance and fee reports: on screen, CSV for Excel, or print / PDF
- Optional password lock, backup & restore

## How numbers are worked out
- Attendance % = Present ÷ (Present + Absent). Leave days are not counted against the student.
- Fees due = monthly fee × months since joining (the joining month counts).
- Pending = fees due − all payments received (below zero = paid in advance).

## Updating or changing the app
Edit the files in your GitHub repository (pencil icon) or upload new ones. GitHub Pages republishes automatically. Open the site twice to receive an update (the first visit shows the saved copy while the new one downloads).

## Run it on your own computer (optional)
Double-clicking `index.html` works for a quick look, but offline install needs a web address. To test locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Files
```
index.html            the page
css/style.css         design
js/api.js             data storage and calculations (browser database)
js/app.js             screens and buttons
sw.js, manifest...    offline use and “install app”
```

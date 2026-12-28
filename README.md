# Resit Cukai

A phone app for Malaysian personal income tax. Snap a receipt and it tells you whether you can claim it, how much counts, and roughly how much tax it saves. It works for people with a job, a sole-proprietor business, or both.

## What it does

- Reads the shop, date and total from a photo, on the phone itself.
- Checks the receipt against the reliefs and limits for that tax year (2025, 2026 and 2027 are included).
- Estimates tax from salary, bonus, business profit and family details, and shows your tax band and what is left before the next one.
- Lets you plan: each bar on the home screen has a fixed point for what is claimed and a movable one for what you plan to spend, including donations, zakat and business costs, with the tax for the year updating live.
- Keeps receipts on the phone, with backup to Google Drive or a ZIP file, and sharing to WhatsApp or Telegram.
- Deletes receipts after 7 years, counted from the end of the year the return is filed, as LHDN does. Equipment receipts stay until 7 years after their last allowance claim.

## Put it online

The app is a set of plain files, so there is nothing to build. It needs an `https://` address. GitHub Pages is free for public repositories:

1. Put this folder in a GitHub repository.
2. Open Settings, then Pages. Choose "Deploy from a branch", then `main` and `/ (root)`.
3. Open the address on your phone and add it to the home screen.

The app page asks search engines not to list it (the `robots` line in `index.html`). Anyone with the link can still open it.

No personal data is in these files. Receipts stay on each person's own phone.

To try it on a computer, run `npm start` and open http://localhost:8080.

## Turn on Google Drive backup

You need a free Google client ID. Do this once, after the app has its web address.

1. Go to https://console.cloud.google.com and create a project.
2. Under "APIs & Services", then "Library", enable **Google Drive API**.
3. Open "Google Auth Platform". Fill in the app name and your email, choose "External", and publish the app.
4. Under "Data access", add the scope `https://www.googleapis.com/auth/drive.file`. The app can then see only the files it makes.
5. Under "Clients", create a client of type "Web application". Under "Authorised JavaScript origins", add your web address without a path, for example `https://yourname.github.io`.
6. Copy the client ID into `config.js` and upload that file.

## Update the tax rules each year

Phones check `rules/index.json` every time the app opens online and pick up new years by themselves. Someone still has to add each new year's file:

1. Copy the newest `rules/yaXXXX.json`, change the year, and edit the bands, limits and categories using the Ministry of Finance "Tax Measures" document (published on Budget day, usually October) and LHDN's guidance.
2. Add the year to `rules/index.json`. If you correct an existing file, raise its `rev` number.
3. Run `npm test`. It checks the calculations and rejects a badly formed rules file.
4. Upload the files. When a law is confirmed, set `status` to `in_force`.

The app ignores a rules file that fails its checks and keeps using the last good one.

## Where the figures come from

- Ministry of Finance Tax Measures documents for Budgets 2025, 2026 and 2027, read in full.
- LHDN pages, public rulings and form notes. The LHDN website could not be opened directly while this was built, so these were read as search extracts. Each rules file lists its sources.

Points to confirm with LHDN or a tax agent:

- **2027 rules** come from the Budget. News reports say Parliament passed the Finance Bill 2026, but publication in the gazette was not confirmed.
- **Tourism tickets:** LHDN's extracts do not clearly say that family members' tickets count. The app counts only your own.
- **Pensionable civil servants:** the EPF and life insurance split can differ from the RM4,000 + RM3,000 used here.
- **Vehicle limits** (RM50,000 and RM100,000) come from older public rulings.

## Limits to know about

- A web app cannot run while closed, so old receipts are deleted the next time it is opened online. Google Drive copies go at the next backup.
- It cannot delete copies you sent to WhatsApp or Telegram.
- It estimates tax. It does not file returns, and it leaves out unusual cases such as losses from earlier years and foreign income.

## Tests

- `npm test`: tax calculations, receipt parsing and rules files.
- `node tests/touch.cjs`: a plan moves only when its point is dragged. Needs Playwright.
- `node tests/plan.cjs`: the planning sliders. Needs Playwright.
- `node tests/e2e.cjs <photo folder> <screenshot folder>`: the whole app on an emulated phone, with a simulated Google Drive. Needs Playwright and test photos.

## Third-party parts

Tesseract.js and its English data (Apache 2.0 and MIT) read the receipts. Figtree (SIL Open Font License) is the typeface.

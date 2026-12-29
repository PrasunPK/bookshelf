# Bookshelf – a free, mobile-first catalog of your physical books

A Progressive Web App (PWA). Plain HTML/CSS/JS, no build step. The library lives in a free Firebase project.

## What it does
- **Scan a barcode** with the phone camera (native BarcodeDetector on Android Chrome, ZXing-C++ WebAssembly on iPhone/others), or read it from a photo, or type the ISBN.
- **Auto-fills details** from Open Library + Google Books (both free, no key needed) and downloads the cover.
- **Your own cover photo**: take a picture or pick one; it is resized to ~900px JPEG to save space.
- **Fast search** across title, author, ISBN, tags, shelf, notes, lent-to (accent-insensitive, multi-word), plus a Lent out filter, shelf filter, sort, grid or list view.
- **Lent out**: one switch on each book's page, with who has it.
- **History**: the History tab on each book's page shows who added, edited, lent out or took back the book, and when. Entries are stored inside the book itself (`history`), so no extra rules or storage are needed. Changes made before version 34 were not recorded.
- **Duplicate check**: scanning a book you already own opens it instead.
- **Backup / restore** to a single JSON file (covers included) and **CSV export** for spreadsheets.
- Can be **installed to the home screen**.

## Where the data lives (why it costs nothing)
- One library in Cloud Firestore on Firebase's free Spark plan (no payment card): `library/main` holds the owner and invited emails, `library/main/books/*` the books, `library/main/covers/*` compressed covers.
- **Login**: Google. The first account to sign in owns the library. The session stays on the device until sign-out.
- **Sharing**: the owner invites people by Google email, view or edit. `firestore.rules` enforces it; publish that file in the Firebase console (Firestore > Rules) whenever it changes.
- Nothing is stored on devices except the sign-in and display settings. Books and covers are read when the app is open, so it needs internet.
- Books saved on a device by earlier versions move online at sign-in and are deleted locally only after they are read back. **Import from Google Drive** (Settings) brings in the library versions before 29 kept in Drive.
- **Backup / restore** still gives you your own file with every book and cover.

Setup lives in `config.js`: the Firebase web config, and the project's web client ID with `https://prasunpk.github.io/bookshelf/` as an authorised redirect URI.

## Free hosting (pick one; the camera needs HTTPS, which all of these give you)
**GitHub Pages**: create a public repo, upload these files to the root, Settings → Pages → Deploy from branch `main` / root.
URL: `https://<you>.github.io/<repo>/`

**Netlify Drop**: sign in free at app.netlify.com/drop and drag this whole folder onto the page.

**Cloudflare Pages**: Workers & Pages → Create → Pages → Upload assets → drop this folder.

Then on the phone: open the URL → Share / ⋮ menu → **Add to Home Screen**.

## Files
`index.html`, `styles.css`, `app.js` (all app logic), `sw.js` (only removes the offline cache of earlier versions; bump the `?v=` numbers in `index.html` and `app.js` after edits; that number is also the minor version shown in About), `version.js` (GitHub Pages' Jekyll build writes the published commit into it, so do not add a `.nojekyll` file),
`manifest.webmanifest`, `icons/`, `vendor/firebase.js` (Firebase JS SDK 13.5.1, Auth + Firestore Lite, bundled with esbuild, Apache-2.0), `vendor/barcode-detector.js` + `vendor/zxing_reader.wasm` (barcode-detector 3.2.5 / zxing-wasm 3.1.8, MIT; ZXing-C++ Apache-2.0).

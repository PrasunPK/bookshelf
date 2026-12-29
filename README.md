# Bookshelf – a free, mobile-first catalog of your physical books

A Progressive Web App (PWA). Plain HTML/CSS/JS, no build step. The library lives in a free Firebase project.

## What it does
- **Scan a barcode** with the phone camera (native BarcodeDetector on Android Chrome, ZXing-C++ WebAssembly on iPhone/others), or read it from a photo, or type the ISBN.
- **Auto-fills details** from Open Library + Google Books (both free, no key needed) and downloads the cover so it works offline.
- **Your own cover photo**: take a picture or pick one; it is resized to ~900px JPEG to save space.
- **Fast search** across title, author, ISBN, tags, shelf, notes, lent-to (accent-insensitive, multi-word), plus status chips (Unread / Reading / Read / Lent out / Wishlist), shelf filter, sort, grid or list view.
- **Duplicate check**: scanning a book you already own opens it instead.
- **Backup / restore** to a single JSON file (covers included) and **CSV export** for spreadsheets.
- Works **offline** and can be **installed to the home screen**.

## Where the data lives (why it costs nothing)
- One library in Cloud Firestore on Firebase's free Spark plan (no payment card): `library/main` holds the owner and invited emails, `library/main/books/*` the books, `library/main/covers/*` compressed covers.
- **Login**: Google. The first account to sign in owns the library. The session stays on the device until sign-out.
- **Sharing**: the owner invites people by Google email, view or edit. `firestore.rules` enforces it; publish that file in the Firebase console (Firestore > Rules) whenever it changes.
- Every device keeps a full copy in IndexedDB, so browsing works offline. Only changes are fetched or sent.
- **Backup / restore** still gives you your own file with every book and cover.

Setup lives in `config.js`: the Firebase web config, and the project's web client ID with `https://prasunpk.github.io/bookshelf/` as an authorised redirect URI. Without them the app keeps books on the device only.

## Free hosting (pick one; the camera needs HTTPS, which all of these give you)
**GitHub Pages**: create a public repo, upload these files to the root, Settings → Pages → Deploy from branch `main` / root.
URL: `https://<you>.github.io/<repo>/`

**Netlify Drop**: sign in free at app.netlify.com/drop and drag this whole folder onto the page.

**Cloudflare Pages**: Workers & Pages → Create → Pages → Upload assets → drop this folder.

Then on the phone: open the URL → Share / ⋮ menu → **Add to Home Screen**.

## Files
`index.html`, `styles.css`, `app.js` (all app logic), `sw.js` (offline cache – bump `VERSION` after edits),
`manifest.webmanifest`, `icons/`, `vendor/firebase.js` (Firebase JS SDK 13.5.1, Auth + Firestore Lite, bundled with esbuild, Apache-2.0), `vendor/barcode-detector.js` + `vendor/zxing_reader.wasm` (barcode-detector 3.2.5 / zxing-wasm 3.1.8, MIT; ZXing-C++ Apache-2.0).

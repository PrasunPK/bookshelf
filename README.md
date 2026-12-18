# Bookshelf – a free, mobile-first catalog of your physical books

A Progressive Web App (PWA). Plain HTML/CSS/JS, no build step, no server, no account.

## What it does
- **Scan a barcode** with the phone camera (native BarcodeDetector on Android Chrome, ZXing-C++ WebAssembly on iPhone/others), or read it from a photo, or type the ISBN.
- **Auto-fills details** from Open Library + Google Books (both free, no key needed) and downloads the cover so it works offline.
- **Your own cover photo**: take a picture or pick one; it is resized to ~900px JPEG to save space.
- **Fast search** across title, author, ISBN, tags, shelf, notes, lent-to (accent-insensitive, multi-word), plus status chips (Unread / Reading / Read / Lent out / Wishlist), shelf filter, sort, grid or list view.
- **Duplicate check**: scanning a book you already own opens it instead.
- **Backup / restore** to a single JSON file (covers included) and **CSV export** for spreadsheets.
- Works **offline** and can be **installed to the home screen**.

## Where the data lives (why it costs nothing)
Everything is stored in the phone browser's IndexedDB. Nothing is uploaded anywhere.
That also means: **save a backup now and then** (Backup tab → share to Google Drive / iCloud / email).
Restoring the same file on another device moves your library there.

## Free hosting (pick one; the camera needs HTTPS, which all of these give you)
**GitHub Pages**: create a public repo, upload these files to the root, Settings → Pages → Deploy from branch `main` / root.
URL: `https://<you>.github.io/<repo>/`

**Netlify Drop**: sign in free at app.netlify.com/drop and drag this whole folder onto the page.

**Cloudflare Pages**: Workers & Pages → Create → Pages → Upload assets → drop this folder.

Then on the phone: open the URL → Share / ⋮ menu → **Add to Home Screen**.

## Files
`index.html`, `styles.css`, `app.js` (all app logic), `sw.js` (offline cache – bump `VERSION` after edits),
`manifest.webmanifest`, `icons/`, `vendor/barcode-detector.js` + `vendor/zxing_reader.wasm` (barcode-detector 3.2.5 / zxing-wasm 3.1.8, MIT; ZXing-C++ Apache-2.0).

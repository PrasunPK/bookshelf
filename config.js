// Site-wide settings (safe to be public: both are locked to https://prasunpk.github.io in Google Cloud).
window.BOOKSHELF_CONFIG = {
  // Google Books API key: book details from a barcode. Restrict to Websites: https://prasunpk.github.io/* and Books API.
  googleBooksKey: 'AIzaSyCNyXZxZjNk2Pe2CqQDSndxOqw5B4eBpuQ',
  // OAuth 2.0 Client ID (Web application) for Google Drive sync (scope drive.file). Authorized JavaScript origin: https://prasunpk.github.io
  // Free Cloudflare Worker (lookup-worker/worker.js) that finds books on bookshop sites. Leave '' to turn off.
  lookupUrl: 'https://bookshelf-lookup.prasun17j.workers.dev',
  googleClientId: '65327494904-o5htufu2e4ida2sdhkfvjun4bvklcc6f.apps.googleusercontent.com'
};

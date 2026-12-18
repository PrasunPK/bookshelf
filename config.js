// Site-wide settings (safe to be public: both are locked to https://prasunpk.github.io in Google Cloud).
window.BOOKSHELF_CONFIG = {
  // Google Books API key: book details from a barcode. Restrict to Websites: https://prasunpk.github.io/* and Books API.
  googleBooksKey: 'AIzaSyCNyXZxZjNk2Pe2CqQDSndxOqw5B4eBpuQ',
  // OAuth 2.0 Client ID (Web application) for Google Drive sync (scope drive.file). Authorized JavaScript origin: https://prasunpk.github.io
  googleClientId: '65327494904-o5htufu2e4ida2sdhkfvjun4bvklcc6f.apps.googleusercontent.com',
  // Gemini API key (aistudio.google.com, project WITHOUT billing so it stays free): reads details from cover photos.
  // Restrict to Websites: https://prasunpk.github.io/* and Generative Language API.
  geminiKey: ''
};

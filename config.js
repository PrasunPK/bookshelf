// Site-wide settings (safe to be public: both are locked to https://prasunpk.github.io in Google Cloud).
window.BOOKSHELF_CONFIG = {
  // Google Books API key: book details from a barcode. Restrict to Websites: https://prasunpk.github.io/* and Books API.
  googleBooksKey: 'AIzaSyCNyXZxZjNk2Pe2CqQDSndxOqw5B4eBpuQ',
  // Firebase project that holds the library (Project settings > Your apps). Public by design: firestore.rules decides who gets in.
  firebase: null,
  // Web client ID of the same Firebase project. Authorised redirect URI: https://prasunpk.github.io/bookshelf/
  signInClientId: ''
};

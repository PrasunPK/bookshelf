// Site-wide settings (safe to be public: both are locked to https://prasunpk.github.io in Google Cloud).
window.BOOKSHELF_CONFIG = {
  // Google Books API key: book details from a barcode. Restrict to Websites: https://prasunpk.github.io/* and Books API.
  googleBooksKey: 'AIzaSyCNyXZxZjNk2Pe2CqQDSndxOqw5B4eBpuQ',
  // Firebase project that holds the library (Project settings > Your apps). Public by design: firestore.rules decides who gets in.
  firebase: {
    apiKey: 'AIzaSyAQv7PxuJUaiviNZI4t6WmZ-_yAv1PuWHY',
    authDomain: 'bookshelf-archive.firebaseapp.com',
    projectId: 'bookshelf-archive',
    appId: '1:1031051433937:web:5116e104ce1b15814df2f0'
  },
  // Web client ID of the same Firebase project. Authorised redirect URI: https://prasunpk.github.io/bookshelf/
  signInClientId: '1031051433937-2bsk1kheh96jjocbdo1k872r90g30qkt.apps.googleusercontent.com',
  // The old Drive client, only for importing the library that earlier versions kept in Google Drive.
  driveClientId: '65327494904-o5htufu2e4ida2sdhkfvjun4bvklcc6f.apps.googleusercontent.com'
};

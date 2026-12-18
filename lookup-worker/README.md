# Bookshelf lookup helper (Cloudflare Worker, free)

Fills in books that Google Books and Open Library don't know (many Indian / Bengali titles)
by searching the web for the ISBN and reading the bookshop page (title, author, publisher, cover).

Deploy (5 minutes, free plan, no card):
1. Sign up at https://dash.cloudflare.com/sign-up
2. Workers & Pages → Create → Create Worker → name it `bookshelf-lookup` → Deploy
3. Edit code → replace everything with `worker.js` from this folder → Deploy
4. Copy the URL (https://bookshelf-lookup.<you>.workers.dev) and put it in `config.js` as `lookupUrl`.

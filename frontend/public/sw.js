// RAREMEDIA shop: a service worker that does nothing except exist.
//
// On GitHub Pages the shop shares its address (raremedia25.github.io) with another
// site at the top level, whose offline cache answers for every page under that
// address, the shop's folder included. A browser gives a page to the service worker
// with the most specific folder, so registering this one for the shop's folder keeps
// the other site from showing its own pages here. It has no "fetch" handler: every
// request goes to the network as normal and nothing is cached.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

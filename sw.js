/* AK Chaty: lets the app open with no internet.
   The page and its helper script open from this phone first and refresh quietly in the background. */
var PAGES = "akchaty-pages-v1", LIBS = "akchaty-libs-v1", IMGS = "akchaty-imgs-v1";

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

function tell(msg) { self.clients.matchAll().then(function (list) { list.forEach(function (c) { c.postMessage(msg); }); }); }

function trim(name, max) {
  caches.open(name).then(function (c) {
    c.keys().then(function (keys) { if (keys.length > max) c.delete(keys[0]).then(function () { trim(name, max); }); });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  /* the app itself: open from the phone, refresh in the background */
  if (url.origin === self.location.origin) {
    e.respondWith(caches.open(PAGES).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) {
            var old = hit && (hit.headers.get("etag") || hit.headers.get("content-length"));
            var now = res.headers.get("etag") || res.headers.get("content-length");
            c.put(req, res.clone());
            if (hit && old !== now) tell("update-ready");
          }
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      });
    }));
    return;
  }

  /* the helper script the app needs */
  if (url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(caches.open(LIBS).then(function (c) {
      return c.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) { if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()); return res; });
      });
    }));
    return;
  }

  /* pictures already seen (profile photos, posts, chat photos) */
  if (req.destination === "image" && url.pathname.indexOf("/storage/v1/object/public/") !== -1) {
    e.respondWith(caches.open(IMGS).then(function (c) {
      return c.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) { if (res && (res.ok || res.type === "opaque")) { c.put(req, res.clone()); trim(IMGS, 150); } return res; });
      });
    }));
  }
});

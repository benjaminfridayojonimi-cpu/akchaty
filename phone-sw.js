/* AK Phone: lets the app open with no internet.
   The app page always loads the newest version first. The saved copy is used only when there is no internet or the network is slow. */
var PAGES = "akphone-pages-v1", LIBS = "akphone-libs-v1", IMGS = "akphone-imgs-v1";

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n.indexOf("akphone-pages-") === 0 && n !== PAGES; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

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

  /* the app itself: newest version first, saved copy only if offline or slow */
  if (url.origin === self.location.origin) {
    e.respondWith(caches.open(PAGES).then(function (c) {
      return new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () {
          c.match(req).then(function (hit) { if (hit && !done) { done = true; resolve(hit); } });
        }, 4000);
        fetch(req, { cache: "no-cache" }).then(function (res) {
          clearTimeout(timer);
          if (res && res.ok) c.put(req, res.clone());
          if (!done) { done = true; resolve(res); }
        }).catch(function () {
          clearTimeout(timer);
          c.match(req).then(function (hit) { if (!done) { done = true; resolve(hit || Response.error()); } });
        });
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

/* ---------- push notifications (message alerts and incoming calls when the app is closed) ---------- */
var THUMB = "\uD83D\uDC4D";
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if (list[i].visibilityState === "visible") return; }
    var opts = {
      body: d.body || "New message",
      icon: d.icon || "ak-phone-192.png",
      badge: "ak-phone-badge-96.png",
      tag: d.tag || "akphone",
      renotify: true,
      data: { url: "app.html?app=phone", chat: d.chat || null, reply: d.reply || null, icon: d.icon || "ak-phone-192.png", call: !!d.call }
    };
    if (d.call) {
      opts.icon = "ak-phone-192.png"; opts.data.icon = "ak-phone-192.png";
      opts.body = "AK Phone \u2022 " + (d.body || "Incoming call");
      opts.requireInteraction = true;
      opts.vibrate = [400, 200, 400, 200, 400, 200, 400];
      opts.actions = [{ action: "answer", title: "Answer" }, { action: "decline", title: "Decline" }];
    } else if (d.reply) {
      opts.actions = [{ action: "q1", title: THUMB }, { action: "q2", title: "OK" }];
    }
    return self.registration.showNotification(d.title || "AK Phone", opts);
  }));
});
self.addEventListener("notificationclick", function (e) {
  var n = e.notification, data = n.data || {}, url = data.url || "app.html?app=phone";
  if (data.call && e.action === "decline") { n.close(); return; }
  var text = e.action === "q1" ? THUMB : e.action === "q2" ? "OK" : (e.action === "reply" && e.reply ? String(e.reply).trim() : "");
  if (text && data.reply && data.reply.url) {
    e.waitUntil(fetch(data.reply.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": data.reply.key, "Authorization": "Bearer " + data.reply.key },
      body: JSON.stringify({ token: data.reply.token, text: text })
    }).then(function (r) { if (!r.ok) throw new Error("fail"); return true; }).catch(function () { return false; }).then(function (ok) {
      return self.registration.showNotification(n.title, {
        body: ok ? "You: " + text : "Reply not sent. Tap to open the chat.",
        icon: data.icon, badge: "ak-phone-badge-96.png", tag: n.tag, renotify: false, silent: true, data: data
      });
    }));
    return;
  }
  n.close();
  var chat = data.chat;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if ("focus" in list[i]) { if (chat) list[i].postMessage({ type: "open-chat", id: chat }); return list[i].focus(); }
    }
    return self.clients.openWindow(url + (chat ? (url.indexOf("?") >= 0 ? "&" : "?") + "chat=" + encodeURIComponent(chat) : ""));
  }));
});

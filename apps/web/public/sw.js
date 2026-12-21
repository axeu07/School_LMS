/*
 * Opens LessonBox without internet: keeps the app's pages and files on this
 * device. It never touches the school's records (those are encrypted by
 * src/services/offline-vault.ts) or requests to the API.
 * Registered by src/features/demo/offline-status.tsx, production builds only.
 */
const pages = "lessonbox-pages-v1";
const data = "lessonbox-page-data-v1";
const files = "lessonbox-files-v1";
const offlinePage = "/offline.html";
const waitMs = 8000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(pages)
      .then((cache) => cache.add(offlinePage))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name.startsWith("lessonbox-") &&
                ![pages, data, files].includes(name),
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const good = (response) =>
  response.ok && response.type === "basic" && !response.redirected;

async function put(name, key, response, most) {
  if (!good(response)) return;
  const cache = await caches.open(name);
  await cache.put(key, response);
  const keys = await cache.keys();
  // Oldest first: files of earlier versions go.
  for (const old of keys.slice(0, Math.max(0, keys.length - most)))
    await cache.delete(old);
}

/** Files whose name changes with their content: the kept one is right. */
async function kept(event) {
  const cache = await caches.open(files);
  const hit = await cache.match(event.request, { ignoreVary: true });
  if (hit) return hit;
  const response = await fetch(event.request);
  event.waitUntil(put(files, event.request, response.clone(), 1500));
  return response;
}

/** The newest page when there is internet, else the kept one. */
async function newest(event, name, key, most, fallback) {
  const find = async () =>
    (await caches.open(name)).match(key, { ignoreVary: true });
  const load = fetch(event.request).then((response) => {
    event.waitUntil(put(name, key, response.clone(), most));
    return response;
  });
  // A network that never answers counts as offline once a copy exists.
  const slow = new Promise((resolve) => setTimeout(resolve, waitMs)).then(
    async () => (await find()) || load,
  );
  try {
    const response = await Promise.race([load, slow]);
    if (response.status < 502 || response.status > 504) return response;
    return (await find()) || response;
  } catch (error) {
    const hit = (await find()) || (fallback && (await fallback()));
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/sw.js"
  )
    return;
  if (request.mode === "navigate")
    event.respondWith(
      newest(event, pages, url.pathname, 200, async () =>
        (await caches.open(pages)).match(offlinePage),
      ),
    );
  else if (url.pathname.startsWith("/_next/static/"))
    event.respondWith(kept(event));
  else if (request.headers.get("RSC") || url.searchParams.has("_rsc"))
    event.respondWith(newest(event, data, request.url, 600));
  else if (/\.(png|svg|ico|jpg|webp|webmanifest)$/.test(url.pathname))
    event.respondWith(newest(event, files, request.url, 1500));
});

/** Fetches pages nobody has opened yet, with the files they need. */
async function warm(urls) {
  const pageCache = await caches.open(pages);
  const fileCache = await caches.open(files);
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const response = await fetch(url);
        if (!good(response)) continue;
        const html = await response.clone().text();
        const needed = new Set(
          html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) || [],
        );
        let complete = true;
        for (const file of needed) {
          if (await fileCache.match(file, { ignoreVary: true })) continue;
          const asset = await fetch(file);
          if (good(asset)) await fileCache.put(file, asset);
          else complete = false;
        }
        // Kept only with everything it needs to run.
        if (complete) await pageCache.put(url, response);
      } catch {
        // Offline again: the rest waits for the next start.
        return;
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "warm" && Array.isArray(event.data.urls))
    event.waitUntil(
      warm(event.data.urls).then(() => {
        if (event.source) event.source.postMessage({ type: "warmed" });
      }),
    );
});

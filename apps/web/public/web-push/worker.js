// Separate scope. No fetch handler or Cache Storage access.
function internalPath(path) {
  return typeof path === "string" &&
    /^\/app\/(?:g\/[\w-]{1,200}|c\/[\w-]{1,200}\?space=[\w-]{1,200}|[\w-]{1,200})$/.test(path)
    ? path
    : "/app";
}

async function closed(id) {
  if (!id) return false;
  try {
    const response = await fetch("/rpc/notifications/webPushOpen", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { id } }),
      signal: AbortSignal.timeout(1800),
    });
    if (response.status === 401 || response.status === 403) return true;
    return response.ok && (await response.json()).json === false;
  } catch {
    return false;
  }
}

async function show(event) {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    // Safari requires a visible notification even for an unreadable push.
  }
  const settled = await closed(payload?.check);
  const tasks = [
    self.registration.showNotification(settled ? payload.closed : payload?.title || "Secondfire", {
      tag: payload?.tag,
      silent: settled || payload?.silent,
      data: internalPath(payload?.path),
    }),
  ];
  if (
    !settled &&
    Number.isSafeInteger(payload?.badge) &&
    payload.badge >= 0 &&
    self.navigator.setAppBadge
  )
    tasks.push(self.navigator.setAppBadge(payload.badge).catch(() => undefined));
  await Promise.all(tasks);
}
self.addEventListener("push", (event) => event.waitUntil(show(event)));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.openWindow(
      new URL(internalPath(event.notification.data), self.location.origin).href,
    ),
  );
});

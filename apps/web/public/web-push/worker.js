// Separate scope. No fetch handler or Cache Storage access.
function internalPath(path) {
  return typeof path === "string" &&
    /^\/app\/(?:g\/[\w-]{1,200}|c\/[\w-]{1,200}\?space=[\w-]{1,200}|[\w-]{1,200})$/.test(path)
    ? path
    : "/app";
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    // Safari requires a visible notification even for an unreadable push.
  }
  const tasks = [
    self.registration.showNotification(payload?.title || "Secondfire", {
      tag: payload?.tag,
      silent: payload?.silent,
      data: internalPath(payload?.path),
    }),
  ];
  if (Number.isSafeInteger(payload?.badge) && payload.badge >= 0 && self.navigator.setAppBadge)
    tasks.push(self.navigator.setAppBadge(payload.badge).catch(() => undefined));
  event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.openWindow(
      new URL(internalPath(event.notification.data), self.location.origin).href,
    ),
  );
});

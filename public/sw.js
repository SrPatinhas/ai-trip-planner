// Shows price notifications, also when no tab is open.
self.addEventListener("push", (event) => {
  const { title, body } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: "/icon.svg", tag: "price-watch" }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(([tab]) => (tab ? tab.focus() : self.clients.openWindow("/"))),
  );
});

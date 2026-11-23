const applicationListeners = new Map();

export function subscribeToApplication(applicationId, listener) {
  let listeners = applicationListeners.get(applicationId);
  if (!listeners) {
    listeners = new Set();
    applicationListeners.set(applicationId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) applicationListeners.delete(applicationId);
  };
}

export function publishApplicationEvent(event) {
  for (const listener of applicationListeners.get(event.applicationId) || []) listener(event);
}
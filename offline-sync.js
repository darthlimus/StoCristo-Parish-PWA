const offlineDb = new Dexie('ParishOfflineSyncDB');
offlineDb.version(1).stores({
  syncQueue: '++queueId, endpoint, method, createdAt'
});

async function submitOrQueueRequest(endpoint, method, payload) {
  if (navigator.onLine) {
    try {
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      // Fall back to offline queue if network request fails
    }
  }

  await offlineDb.syncQueue.add({
    endpoint,
    method,
    payload,
    createdAt: new Date().toISOString()
  });

  return {
    offlineQueued: true,
    message: 'Saved offline. Will sync when connection returns.'
  };
}

async function flushSyncQueue() {
  if (!navigator.onLine || !offlineDb?.syncQueue) return;

  const pending = await offlineDb.syncQueue.orderBy('queueId').toArray();
  for (const item of pending) {
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.payload)
      });
      if (res.ok) {
        await offlineDb.syncQueue.delete(item.queueId);
      }
    } catch (err) {
      break;
    }
  }
}

window.addEventListener('online', flushSyncQueue);
window.addEventListener('load', flushSyncQueue);
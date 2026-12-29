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
// =========================================================
// offline-sync.js — Offline Queue, Form Submission & Sync
// =========================================================

(function () {
    const FALLBACK_QUEUE_KEY = 'parish_offline_sync_queue_v1';

    async function readFallbackQueue() {
        try {
            return JSON.parse(localStorage.getItem(FALLBACK_QUEUE_KEY) || '[]');
        } catch {
            return [];
        }
    }

    async function writeFallbackQueue(items) {
        try {
            localStorage.setItem(FALLBACK_QUEUE_KEY, JSON.stringify(items));
        } catch (err) {
            console.warn('Failed to write fallback sync queue:', err);
        }
    }

    // Only define enqueueOfflineAction if your file doesn't already have one
    if (typeof window.enqueueOfflineAction !== 'function') {
        window.enqueueOfflineAction = async function enqueueOfflineAction(storeName, action, payload) {
            const queueItem = {
                id: `SYNC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                store: storeName,
                action,
                payload,
                createdAt: new Date().toISOString(),
                retries: 0
            };

            if (typeof db !== 'undefined' && db.syncQueue) {
                await db.syncQueue.put(queueItem);
            } else {
                const items = await readFallbackQueue();
                items.push(queueItem);
                await writeFallbackQueue(items);
            }

            return queueItem;
        };
    }

    // Helper to send a single queued item to your API
    async function sendQueuedItem(item) {
        if (!window.PARISH_API_URL) {
            throw new Error('PARISH_API_URL is not configured');
        }

        const endpointMap = {
            applications: '/applications'
        };
        const endpoint = endpointMap[item.store] || `/${item.store}`;
        const method = item.action === 'update' ? 'PUT' : 'POST';

        const response = await fetch(`${window.PARISH_API_URL}${endpoint}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(item.payload)
        });

        if (!response.ok) {
            throw new Error(`Sync failed with HTTP ${response.status}`);
        }

        // Mark record as synced in Dexie if present
        if (
            typeof db !== 'undefined' &&
            db[item.store] &&
            item.payload &&
            item.payload.id !== undefined
        ) {
            const existing = await db[item.store].get(item.payload.id);
            if (existing) {
                await db[item.store].put({
                    ...existing,
                    syncStatus: 'synced',
                    syncedAt: new Date().toISOString()
                });
            }
        }
    }

    // Only define flushSyncQueue if your file doesn't already have one
    if (typeof window.flushSyncQueue !== 'function') {
        window.flushSyncQueue = async function flushSyncQueue() {
            if (!navigator.onLine) return { flushed: 0, remaining: 0 };

            let flushed = 0;

            if (typeof db !== 'undefined' && db.syncQueue) {
                const pending = await db.syncQueue.toArray();
                for (const item of pending) {
                    try {
                        await sendQueuedItem(item);
                        await db.syncQueue.delete(item.id);
                        flushed += 1;
                    } catch (err) {
                        console.warn('Queued item will retry later:', item.id, err);
                    }
                }
                const remaining = await db.syncQueue.count();
                return { flushed, remaining };
            } else {
                const items = await readFallbackQueue();
                const stillPending = [];
                for (const item of items) {
                    try {
                        await sendQueuedItem(item);
                        flushed += 1;
                    } catch (err) {
                        stillPending.push(item);
                    }
                }
                await writeFallbackQueue(stillPending);
                return { flushed, remaining: stillPending.length };
            }
        };
    }

    // Saves form submission locally first, attempts API upload if online,
    // queues for later if offline/failed, and clears the form draft on success.
    window.persistFormSubmissionOfflineAware = async function persistFormSubmissionOfflineAware({
        formId,
        record,
        endpoint = '/applications',
        method = 'POST',
        storeName = 'applications'
    }) {
        const isOnline = navigator.onLine;

        const finalRecord = {
            ...record,
            syncStatus: isOnline ? 'synced' : 'pending_sync',
            updatedAt: new Date().toISOString()
        };

        if (typeof db !== 'undefined' && db[storeName]) {
            await db[storeName].put(finalRecord);
        }

        if (isOnline && window.PARISH_API_URL) {
            try {
                const response = await fetch(`${window.PARISH_API_URL}${endpoint}`, {
                    method,
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(finalRecord)
                });

                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }

                finalRecord.syncStatus = 'synced';
                finalRecord.syncedAt = new Date().toISOString();
                if (typeof db !== 'undefined' && db[storeName]) {
                    await db[storeName].put(finalRecord);
                }
            } catch (err) {
                console.warn('Online submit failed; queuing offline:', err);
                finalRecord.syncStatus = 'pending_sync';
                if (typeof db !== 'undefined' && db[storeName]) {
                    await db[storeName].put(finalRecord);
                }
                await window.enqueueOfflineAction(storeName, 'create', finalRecord);
            }
        } else {
            await window.enqueueOfflineAction(storeName, 'create', finalRecord);
        }

        if (formId && typeof window.clearFormDraft === 'function') {
            window.clearFormDraft(formId);
        }

        return finalRecord;
    };

    // Refresh whatever list/UI renderers exist in index_4.html
    async function refreshAfterSync() {
        if (typeof window.renderApplicationsList === 'function') {
            await window.renderApplicationsList();
        }
        if (typeof window.updateOfflineUI === 'function') {
            window.updateOfflineUI();
        }
    }

    // Automatically flush queued form submissions when connection comes back
    window.addEventListener('online', async () => {
        if (typeof window.flushSyncQueue === 'function') {
            await window.flushSyncQueue();
        }
        await refreshAfterSync();
    });

    // Also try flushing on load if already online
    window.addEventListener('DOMContentLoaded', async () => {
        if (navigator.onLine && typeof window.flushSyncQueue === 'function') {
            await window.flushSyncQueue();
            await refreshAfterSync();
        }
    });
})();
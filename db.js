// db.js — Unified Dexie Database Layer for Santuario Del Sto. Cristo Parish Portal
function generateUserUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'usr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * Ensures any user record (parishioner, staff, or priest) has a persistent uuid.
 */
async function ensureUserUuid(userRecord) {
    if (!userRecord) return null;
    if (userRecord.uuid) return userRecord;

    const newUuid = generateUserUuid();
    userRecord.uuid = newUuid;

    if (typeof db !== 'undefined' && db.users && userRecord.id !== undefined) {
        try {
            await db.users.update(userRecord.id, { uuid: newUuid });
        } catch (_) { }
    }
    return userRecord;
}

/**
 * Builds a normalized session object for parishioners, staff, or priests.
 */
function buildUserSession(userRecord) {
    const resolvedUuid = userRecord.uuid || generateUserUuid();
    const role = (userRecord.role || 'parishioner').toLowerCase();
    return {
        id: resolvedUuid,
        uuid: resolvedUuid,
        dbId: userRecord.id,
        fullName: userRecord.fullName || '',
        email: userRecord.email || '',
        role,
        password: String(userRecord.password ?? '')
    };
}

function matchesUserIdentifier(recordValue, userOrSession) {
    if (!recordValue || !userOrSession) return false;
    const valStr = String(recordValue).trim();
    const candidates = [
        userOrSession.uuid,
        userOrSession.id,
        userOrSession.dbId
    ]
        .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
        .map(v => String(v).trim());

    return candidates.includes(valStr);
}

async function generateSalt(byteLength = 16) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
    const encoder = new TextEncoder();
    const data = encoder.encode(`${salt}:${password}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function handleRoleSignIn(emailInput, passwordInput, storageKey = 'currentAdminUser') {
    const email = String(emailInput || '').trim().toLowerCase();
    const password = String(passwordInput || '').trim();

    const user = await db.users.where('email').equalsIgnoreCase(email).first();
    if (!user || String(user.password ?? '') !== password) {
        throw new Error('Invalid email or password.');
    }

    await ensureUserUuid(user);
    const session = buildUserSession(user);
    localStorage.setItem(storageKey, JSON.stringify(session));
    return session;
}

async function assignPriestToApplication(appId, priestUserRecord) {
    await ensureUserUuid(priestUserRecord);
    const key = typeof resolveRecordKey === 'function' ? resolveRecordKey(appId) : appId;

    await db.applications.update(key, {
        assignedPriest: priestUserRecord.fullName || '',
        assignedPriestUuid: priestUserRecord.uuid,
        assignedPriestId: priestUserRecord.uuid,
        updatedAt: new Date().toISOString()
    });
}

// 1. Active Portal Database
const db = new Dexie('ParishPortalDB');
db.version(3).stores({
    applications: '++id, referenceId, userId, sacramentType, status, archived, syncStatus, createdAt',
    archivedApplications: '++id, originalAppId, referenceId, userId, sacramentType, status, archivedAt, createdAt',
    notifications: '++id, userId, referenceId, isRead, createdAt',
    users: '++id, email, role',
    sync_queue: '++id, entity, referenceId, method, path, status, attempts, nextRetryAt, createdAt'
});

// 2. Separate Archives Database for Completed Applications
const archiveDb = new Dexie('ParishPortalArchiveDB');
archiveDb.version(1).stores({
    completedApplications: '++id, originalId, referenceId, userId, applicantName, applicantEmail, sacramentType, preferredDate, confirmedDate, confirmedTime, seminarOrInterviewDate, certificateUploaded, completedAt, archivedAt, createdAt'
});

function resolveRecordKey(appId) {
    if (typeof appId === 'number') return appId;
    const str = String(appId ?? '').trim();
    if (str !== '' && !isNaN(Number(str))) return Number(str);
    return appId;
}

/**
 * Converts a File object into a structured certificate attachment object.
 */
function readFileAsCertificatePayload(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error('No certificate file provided.'));
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            resolve({
                name: file.name,
                size: file.size,
                type: file.type,
                data: e.target.result,
                uploadedAt: new Date().toISOString()
            });
        };
        reader.onerror = () => reject(new Error('Failed to read certificate file.'));
        reader.readAsDataURL(file);
    });
}

/**
 * Schedules or updates a seminar / interview date on an active application.
 */
async function setSeminarOrInterviewDate(appId, dateStr, options = {}) {
    const key = resolveRecordKey(appId);
    const app = await db.applications.get(key);
    if (!app) throw new Error('Application not found in active database.');

    const nowIso = new Date().toISOString();
    const updateData = {
        seminarOrInterviewDate: dateStr || null,
        updatedAt: nowIso
    };

    if (options.status) {
        updateData.status = options.status;
    }
    if (options.confirmedTime) {
        updateData.confirmedTime = options.confirmedTime;
    }

    await db.applications.update(key, updateData);
    return db.applications.get(key);
}

/**
 * Attaches a certificate file and preserves details on an active application,
 * then optionally moves it into ParishPortalArchiveDB.completedApplications.
 */
async function uploadCertificateAndArchive(appId, file, { moveToArchive = true, changedBy = 'Admin' } = {}) {
    const key = resolveRecordKey(appId);
    const app = await db.applications.get(key);
    if (!app) {
        throw new Error('Application not found in active database.');
    }

    const certPayload = await readFileAsCertificatePayload(file);
    const nowIso = new Date().toISOString();

    const clonedDetails = deepClone(app.details, {});
    const clonedDocuments = deepClone(app.documents, []);
    const clonedCert = deepClone(certPayload, null);

    await db.applications.update(key, {
        certificateUploaded: Boolean(clonedCert),
        digitalCertificate: clonedCert,
        details: clonedDetails,
        documents: clonedDocuments,
        status: 'Completed',
        updatedAt: nowIso
    });

    if (moveToArchive) {
        return moveApplicationToArchive(key, { changedBy, requireCertificate: true });
    }

    return db.applications.get(key);
}

/**
 * Moves a completed application from ParishPortalDB.applications into db.archivedApplications.
 */
async function moveApplicationToArchive(appId, { changedBy = 'Admin', requireCertificate = true } = {}) {
    const key = resolveRecordKey(appId);
    const app = await db.applications.get(key);
    if (!app) {
        throw new Error('Application not found in active applications.');
    }

    const hasCert = Boolean(app.certificateUploaded && app.digitalCertificate);
    if (requireCertificate && !hasCert) {
        throw new Error('Official certificate is required before moving application to archives.');
    }

    const nowIso = new Date().toISOString();
    const existingHistory = Array.isArray(app.statusHistory) ? app.statusHistory : [];

    const historyEntry = {
        oldStatus: app.status || 'Scheduled for Ceremony',
        newStatus: 'Completed',
        adminNote: 'Moved to archivedApplications.',
        changedAt: nowIso,
        changedBy
    };

    const archiveRecord = {
        ...app,
        originalAppId: app.id,
        status: 'Completed',
        archived: true,
        certificateUploaded: Boolean(app.certificateUploaded || app.digitalCertificate),
        digitalCertificate: app.digitalCertificate || null,
        details: app.details || {},
        documents: app.documents || [],
        completedAt: app.completedAt || nowIso,
        archivedAt: nowIso,
        updatedAt: nowIso,
        statusHistory: [...existingHistory, historyEntry]
    };

    delete archiveRecord.id;

    await db.transaction('rw', db.applications, db.archivedApplications, async () => {
        await db.archivedApplications.add(archiveRecord);
        await db.applications.delete(key);
    });

    return archiveRecord;
}

/**
 * Fetches active applications from ParishPortalDB.applications and completed/archived records
 * from ParishPortalArchiveDB.completedApplications and db.archivedApplications.
 */
async function getPortalAndArchiveApplications({ includeArchived = true } = {}) {
    const activeApps = await db.applications.toArray();

    if (!includeArchived) {
        return {
            activeApps,
            archivedApps: [],
            combined: activeApps.map(a => ({ ...a, archived: false }))
        };
    }

    const fromArchiveDb = (typeof archiveDb !== 'undefined' && archiveDb.completedApplications)
        ? await archiveDb.completedApplications.toArray()
        : [];

    const fromLegacyTable = db.archivedApplications
        ? await db.archivedApplications.toArray()
        : [];

    const archivedApps = [...fromArchiveDb, ...fromLegacyTable].map(item => ({
        ...item,
        archived: true,
        details: item.details || {},
        documents: item.documents || [],
        digitalCertificate: item.digitalCertificate || null,
        certificateUploaded: Boolean(item.certificateUploaded || item.digitalCertificate)
    }));

    return {
        activeApps,
        archivedApps,
        combined: [
            ...activeApps.map(a => ({ ...a, archived: false })),
            ...archivedApps
        ]
    };
}

function deepClone(value, fallback) {
    if (value === undefined || value === null) return fallback;
    try {
        if (typeof structuredClone === 'function') {
            return structuredClone(value);
        }
        return JSON.parse(JSON.stringify(value));
    } catch (_) {
        return value;
    }
}

// Optional Laravel + PostgreSQL sync helper (disabled automatically if PARISH_API_URL is unset)
const PARISH_API_BASE = (typeof window !== 'undefined' && window.PARISH_API_URL)
    ? String(window.PARISH_API_URL).replace(/\/+$/, '')
    : '';

function toSnakeApplication(app) {
    return {
        reference_id: app.referenceId,
        user_id: app.userId ?? null,
        applicant_name: app.applicantName ?? null,
        applicant_email: app.applicantEmail ?? null,
        sacrament_type: app.sacramentType,
        status: app.status || 'Pending',
        archived: Boolean(app.archived),
        preferred_date: app.preferredDate ?? null,
        target_date: app.targetDate ?? null,
        confirmed_date: app.confirmedDate ?? null,
        confirmed_time: app.confirmedTime ?? null,
        seminar_or_interview_date: app.seminarOrInterviewDate ?? null,
        details: app.details || {},
        documents: app.documents || [],
        missing_documents: app.missingDocuments || [],
        payment_proof: app.paymentProof ?? null,
        payment_confirmed: Boolean(app.paymentConfirmed),
        payment_reupload_requested: Boolean(app.paymentReuploadRequested),
        payment_rejection_reason: app.paymentRejectionReason ?? null,
        assigned_priest: app.assignedPriest ?? null,
        assigned_priest_uuid: app.assignedPriestUuid ?? null,
        attendance_confirmed: Boolean(app.attendanceConfirmed),
        reschedule_requested: Boolean(app.rescheduleRequested),
        reschedule_reason: app.rescheduleReason ?? null,
        requested_new_date: app.requestedNewDate ?? null,
        admin_notes: app.adminNotes ?? null,
        status_history: app.statusHistory || [],
        certificate_uploaded: Boolean(app.certificateUploaded),
        digital_certificate: app.digitalCertificate ?? null,
        completed_at: app.completedAt ?? null,
        archived_at: app.archivedAt ?? null,
        submitted_at: app.submittedAt ?? app.createdAt ?? new Date().toISOString()
    };
}

function fromSnakeApplication(row) {
    return {
        id: row.id,
        referenceId: row.reference_id,
        userId: row.user_id,
        applicantName: row.applicant_name,
        applicantEmail: row.applicant_email,
        sacramentType: row.sacrament_type,
        status: row.status,
        archived: Boolean(row.archived),
        preferredDate: row.preferred_date,
        targetDate: row.target_date,
        confirmedDate: row.confirmed_date,
        confirmedTime: row.confirmed_time,
        seminarOrInterviewDate: row.seminar_or_interview_date,
        details: row.details || {},
        documents: row.documents || [],
        missingDocuments: row.missing_documents || [],
        paymentProof: row.payment_proof ?? null,
        paymentConfirmed: Boolean(row.payment_confirmed),
        paymentReuploadRequested: Boolean(row.payment_reupload_requested),
        paymentRejectionReason: row.payment_rejection_reason ?? null,
        assignedPriest: row.assigned_priest ?? null,
        assignedPriestUuid: row.assigned_priest_uuid ?? null,
        attendanceConfirmed: Boolean(row.attendance_confirmed),
        rescheduleRequested: Boolean(row.reschedule_requested),
        rescheduleReason: row.reschedule_reason ?? null,
        requestedNewDate: row.requested_new_date ?? null,
        adminNotes: row.admin_notes ?? null,
        statusHistory: row.status_history || [],
        certificateUploaded: Boolean(row.certificate_uploaded),
        digitalCertificate: row.digital_certificate ?? null,
        completedAt: row.completed_at ?? null,
        archivedAt: row.archived_at ?? null,
        submittedAt: row.submitted_at ?? row.created_at,
        createdAt: row.created_at || row.submitted_at || new Date().toISOString()
    };
}

async function apiRequest(path, options = {}) {
    if (!PARISH_API_BASE) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
        const res = await fetch(`${PARISH_API_BASE}${path}`, {
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            signal: controller.signal,
            ...options
        });
        if (!res.ok) throw new Error(`API ${res.status}`);
        return await res.json();
    } catch (err) {
        console.warn(`[Parish Sync] Offline/fallback mode for ${path}:`, err.message);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

let isFlushingSyncQueue = false;

async function flushSyncQueue() {
    if (isFlushingSyncQueue || !PARISH_API_BASE || !navigator.onLine) return;
    isFlushingSyncQueue = true;

    try {
        const nowMs = Date.now();
        const jobs = await db.sync_queue
            .where('status')
            .anyOf('pending', 'failed')
            .filter(job => (job.nextRetryAt || 0) <= nowMs)
            .sortBy('id');

        for (const job of jobs) {
            const remote = await apiRequest(job.path, {
                method: job.method,
                body: JSON.stringify(job.payload)
            });

            if (remote && !remote.error) {
                await db.sync_queue.delete(job.id);

                if (job.entity === 'application' && job.referenceId) {
                    const local = await db.applications.where('referenceId').equals(job.referenceId).first();
                    if (local) {
                        await db.applications.update(local.id, {
                            syncStatus: 'synced',
                            remoteId: remote?.data?.id ?? local.remoteId ?? null
                        });
                    }
                }
            } else {
                const attempts = (job.attempts || 0) + 1;
                const backoffMs = Math.min(60000, 1000 * (2 ** Math.min(attempts, 6)));
                await db.sync_queue.update(job.id, {
                    status: 'failed',
                    attempts,
                    nextRetryAt: Date.now() + backoffMs
                });
            }
        }
    } finally {
        isFlushingSyncQueue = false;
    }
}

if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
        flushSyncQueue();
    });
}

async function syncApplicationCreate(record) {
    const nowIso = new Date().toISOString();
    const toSave = {
        ...record,
        syncStatus: 'pending',
        createdAt: record.createdAt || nowIso,
        updatedAt: nowIso
    };

    const localId = await db.applications.add(toSave);
    const saved = { ...toSave, id: localId };

    await db.sync_queue.add({
        entity: 'application',
        referenceId: saved.referenceId,
        method: 'POST',
        path: '/applications',
        payload: toSnakeApplication(saved),
        status: 'pending',
        attempts: 0,
        nextRetryAt: Date.now(),
        createdAt: nowIso
    });

    flushSyncQueue().catch(() => { });
    return saved;
}

async function syncApplicationUpdate(appId, patch) {
    const key = resolveRecordKey(appId);
    const nowIso = new Date().toISOString();

    await db.applications.update(key, {
        ...patch,
        syncStatus: 'pending',
        updatedAt: nowIso
    });

    const updated = await db.applications.get(key);
    if (updated?.referenceId) {
        await db.sync_queue.add({
            entity: 'application',
            referenceId: updated.referenceId,
            method: 'PATCH',
            path: `/applications/${encodeURIComponent(updated.referenceId)}`,
            payload: toSnakeApplication(updated),
            status: 'pending',
            attempts: 0,
            nextRetryAt: Date.now(),
            createdAt: nowIso
        });
        flushSyncQueue().catch(() => { });
    }
    return updated;
}

async function syncNotificationCreate(notifRecord) {
    const nowIso = new Date().toISOString();
    const id = await db.notifications.add(notifRecord);

    await db.sync_queue.add({
        entity: 'notification',
        referenceId: notifRecord.referenceId ?? null,
        method: 'POST',
        path: '/notifications',
        payload: {
            user_id: String(notifRecord.userId),
            reference_id: notifRecord.referenceId ?? null,
            title: notifRecord.title,
            message: notifRecord.message,
            category: notifRecord.category || 'general',
            is_read: Boolean(notifRecord.isRead)
        },
        status: 'pending',
        attempts: 0,
        nextRetryAt: Date.now(),
        createdAt: nowIso
    });

    flushSyncQueue().catch(() => { });
    return id;
}

async function syncNotificationCreate(notifRecord) {
    const id = await db.notifications.add(notifRecord);
    await apiRequest('/notifications', {
        method: 'POST',
        body: JSON.stringify({
            user_id: String(notifRecord.userId),
            reference_id: notifRecord.referenceId ?? null,
            title: notifRecord.title,
            message: notifRecord.message,
            category: notifRecord.category || 'general',
            is_read: Boolean(notifRecord.isRead)
        })
    });
    return id;
}

async function loadApplicationsWithFallback() {
    const localApps = await db.applications.toArray();
    const remote = await apiRequest('/applications');
    if (!Array.isArray(remote?.data)) {
        return localApps;
    }

    const byRef = new Map();
    for (const app of localApps) {
        if (app.referenceId) byRef.set(app.referenceId, app);
    }
    for (const row of remote.data) {
        const mapped = fromSnakeApplication(row);
        const existing = byRef.get(mapped.referenceId);
        byRef.set(mapped.referenceId, existing ? { ...existing, ...mapped, id: existing.id } : mapped);
    }
    return Array.from(byRef.values());
}

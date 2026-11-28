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
db.version(2).stores({
    applications: '++id, referenceId, userId, sacramentType, status, archived, createdAt',
    archivedApplications: '++id, originalAppId, referenceId, userId, sacramentType, status, archivedAt, createdAt',
    notifications: '++id, userId, referenceId, isRead, createdAt',
    users: '++id, email, role'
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
 * Moves a completed application (including details, documents, certificateUploaded, and digitalCertificate)
 * from ParishPortalDB.applications into ParishPortalArchiveDB.completedApplications.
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

async function getPortalAndArchiveApplications({ includeArchived = true } = {}) {
    const activeApps = await db.applications.toArray();

    if (!includeArchived) {
        return {
            activeApps,
            archivedApps: [],
            combined: activeApps.map(a => ({ ...a, archived: false }))
        };
    }

    const fromArchivedTable = db.archivedApplications
        ? await db.archivedApplications.toArray()
        : [];

    const fromLegacyArchiveDb = (typeof archiveDb !== 'undefined' && archiveDb.completedApplications)
        ? await archiveDb.completedApplications.toArray()
        : [];

    const archivedApps = [...fromArchivedTable, ...fromLegacyArchiveDb].map(item => ({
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

/**
 * Fetches active applications from ParishPortalDB.applications and completed/archived records
 * from ParishPortalArchiveDB.completedApplications (plus any legacy db.archivedApplications rows).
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
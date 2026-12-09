import crypto from 'node:crypto';
import { Firestore, Timestamp } from '@google-cloud/firestore';
import { computeEventStats, generateSecretToken, generateSlug } from '../utils.js';
import {
  RETENTION_DAYS,
  type AdminPlatformMetrics,
  type AdminUserUsageRow,
  type CleanupResult,
  type CreateEventInput,
  type CreateLocalUserInput,
  type EventRecord,
  type EventStore,
  type EventWithSummary,
  type RsvpRecord,
  type RsvpStatus,
  type UpdateEventInput,
  type UpsertGoogleUserInput,
  type UpsertRsvpInput,
  type UserRecord,
} from './types.js';

const FREE_TIER_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GiB Cloud Firestore Always Free
const FIRESTORE_DOC_OVERHEAD_BYTES = 320;

function computeExpiresAtDate(fromDate = new Date(), days = RETENTION_DAYS): Date {
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000);
}

function estimateBytes(obj: unknown): number {
  return Buffer.byteLength(JSON.stringify(obj), 'utf-8') + FIRESTORE_DOC_OVERHEAD_BYTES;
}

export class FirestoreEventStore implements EventStore {
  private db: Firestore;
  private usersCol = 'users';
  private eventsCol = 'events';

  constructor(databaseId?: string) {
    this.db = new Firestore({
      ignoreUndefinedProperties: true,
      preferRest: true,
      ...(databaseId ? { databaseId } : {}),
    });
  }

  private mapUser(data: FirebaseFirestore.DocumentData): UserRecord {
    return {
      id: String(data.id),
      email: String(data.email),
      displayName: String(data.displayName),
      communityName: String(data.communityName ?? ''),
      passwordHash: String(data.passwordHash ?? ''),
      authProvider: (String(data.authProvider || 'local') as 'local' | 'google'),
      createdAt: String(data.createdAt),
      lastLoginAt: String(data.lastLoginAt ?? data.createdAt),
    };
  }

  private mapEvent(data: FirebaseFirestore.DocumentData): EventRecord {
    const createdAt = String(data.createdAt);
    const expiresAt =
      typeof data.expiresAt === 'string'
        ? data.expiresAt
        : computeExpiresAtDate(new Date(createdAt)).toISOString();
    return {
      id: String(data.id),
      ownerId: String(data.ownerId ?? 'legacy'),
      ownerEmail: String(data.ownerEmail ?? ''),
      manageToken: String(data.manageToken),
      title: String(data.title),
      category: String(data.category),
      community: String(data.community ?? ''),
      eventDate: String(data.eventDate),
      eventEndDate: String(data.eventEndDate ?? ''),
      location: String(data.location),
      locationUrl: String(data.locationUrl ?? ''),
      description: String(data.description ?? ''),
      rsvpDeadline: String(data.rsvpDeadline ?? ''),
      createdAt,
      expiresAt,
    };
  }

  private mapRsvp(data: FirebaseFirestore.DocumentData): RsvpRecord {
    const createdAt = String(data.createdAt);
    const expiresAt =
      typeof data.expiresAt === 'string'
        ? data.expiresAt
        : computeExpiresAtDate(new Date(createdAt)).toISOString();
    return {
      id: String(data.id),
      eventId: String(data.eventId),
      editToken: String(data.editToken),
      guestName: String(data.guestName),
      contact: String(data.contact ?? ''),
      status: String(data.status) as RsvpStatus,
      companionsCount: Number(data.companionsCount ?? 0),
      dietaryNotes: String(data.dietaryNotes ?? ''),
      createdAt,
      updatedAt: String(data.updatedAt ?? createdAt),
      expiresAt,
    };
  }

  // --- Utenti ---

  async createLocalUser(input: CreateLocalUserInput): Promise<UserRecord> {
    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const email = input.email.trim().toLowerCase();
    const now = new Date().toISOString();

    const record: UserRecord = {
      id,
      email,
      displayName: input.displayName,
      communityName: input.communityName,
      passwordHash: input.passwordHash,
      authProvider: 'local',
      createdAt: now,
      lastLoginAt: now,
    };

    await this.db.collection(this.usersCol).doc(id).set(record);
    return record;
  }

  async upsertGoogleUser(input: UpsertGoogleUserInput): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.getUserByEmail(email);
    const now = new Date().toISOString();

    if (existing) {
      const updatedName = input.displayName || existing.displayName;
      await this.db.collection(this.usersCol).doc(existing.id).update({
        lastLoginAt: now,
        displayName: updatedName,
      });
      return { ...existing, displayName: updatedName, lastLoginAt: now };
    }

    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const record: UserRecord = {
      id,
      email,
      displayName: input.displayName,
      communityName: '',
      passwordHash: '',
      authProvider: 'google',
      createdAt: now,
      lastLoginAt: now,
    };
    await this.db.collection(this.usersCol).doc(id).set(record);
    return record;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const snap = await this.db
      .collection(this.usersCol)
      .where('email', '==', normalized)
      .limit(1)
      .get();
    if (snap.empty) return null;
    return this.mapUser(snap.docs[0].data());
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const snap = await this.db.collection(this.usersCol).doc(userId).get();
    if (!snap.exists) return null;
    const data = snap.data();
    return data ? this.mapUser(data) : null;
  }

  async touchUserLogin(userId: string): Promise<void> {
    await this.db.collection(this.usersCol).doc(userId).update({
      lastLoginAt: new Date().toISOString(),
    });
  }

  // --- Inviti ---

  async createEvent(
    input: CreateEventInput,
    owner: { ownerId: string; ownerEmail: string } = { ownerId: 'legacy', ownerEmail: '' }
  ): Promise<EventRecord> {
    let id = generateSlug(input.title);
    let docRef = this.db.collection(this.eventsCol).doc(id);
    while ((await docRef.get()).exists) {
      id = generateSlug(input.title);
      docRef = this.db.collection(this.eventsCol).doc(id);
    }

    const manageToken = generateSecretToken(18);
    const now = new Date();
    const createdAt = now.toISOString();
    const expireDate = computeExpiresAtDate(now);
    const expiresAt = expireDate.toISOString();

    const record: EventRecord = {
      id,
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      manageToken,
      ...input,
      createdAt,
      expiresAt,
    };

    // Salviamo anche `ttlExpireAt` come Firestore Timestamp nativo per abilitare
    // la policy TTL nativa automatica di Google Cloud Firestore (a costo €0).
    await docRef.set({
      ...record,
      ttlExpireAt: Timestamp.fromDate(expireDate),
    });

    return record;
  }

  async listEventsByOwner(ownerId: string): Promise<EventWithSummary[]> {
    // Query per ownerId senza orderBy composito così non serve alcun indice composto manuale su Firestore
    const snap = await this.db
      .collection(this.eventsCol)
      .where('ownerId', '==', ownerId)
      .get();

    const events = snap.docs
      .map((d) => this.mapEvent(d.data()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const results: EventWithSummary[] = [];
    for (const ev of events) {
      const rsvps = await this.listRsvps(ev.id);
      results.push({
        ...ev,
        stats: computeEventStats(rsvps),
      });
    }
    return results;
  }

  async getEventBySlug(slug: string): Promise<EventRecord | null> {
    const snap = await this.db.collection(this.eventsCol).doc(slug).get();
    if (!snap.exists) return null;
    const data = snap.data();
    return data ? this.mapEvent(data) : null;
  }

  async getEventByManageToken(manageToken: string): Promise<EventRecord | null> {
    const snap = await this.db
      .collection(this.eventsCol)
      .where('manageToken', '==', manageToken)
      .limit(1)
      .get();
    if (snap.empty) return null;
    return this.mapEvent(snap.docs[0].data());
  }

  async updateEvent(manageToken: string, input: UpdateEventInput): Promise<EventRecord | null> {
    const existing = await this.getEventByManageToken(manageToken);
    if (!existing) return null;

    await this.db.collection(this.eventsCol).doc(existing.id).update({ ...input });
    return {
      ...existing,
      ...input,
    };
  }

  async deleteEvent(manageToken: string): Promise<boolean> {
    const existing = await this.getEventByManageToken(manageToken);
    if (!existing) return false;

    await this.deleteEventAndRsvpsById(existing.id);
    return true;
  }

  private async deleteEventAndRsvpsById(eventId: string): Promise<number> {
    const eventRef = this.db.collection(this.eventsCol).doc(eventId);
    const rsvpsSnap = await eventRef.collection('rsvps').get();
    const rsvpCount = rsvpsSnap.size;

    // Firestore batch limit is 500 writes
    const docsToDelete = [...rsvpsSnap.docs.map((d) => d.ref), eventRef];
    for (let i = 0; i < docsToDelete.length; i += 450) {
      const chunk = docsToDelete.slice(i, i + 450);
      const batch = this.db.batch();
      for (const ref of chunk) batch.delete(ref);
      await batch.commit();
    }
    return rsvpCount;
  }

  // --- RSVP ---

  async listRsvps(eventId: string): Promise<RsvpRecord[]> {
    const snap = await this.db
      .collection(this.eventsCol)
      .doc(eventId)
      .collection('rsvps')
      .orderBy('createdAt', 'desc')
      .get();

    return snap.docs.map((d) => this.mapRsvp(d.data()));
  }

  async getRsvpByEditToken(eventId: string, editToken: string): Promise<RsvpRecord | null> {
    if (!editToken) return null;
    const snap = await this.db
      .collection(this.eventsCol)
      .doc(eventId)
      .collection('rsvps')
      .where('editToken', '==', editToken)
      .limit(1)
      .get();
    if (snap.empty) return null;
    return this.mapRsvp(snap.docs[0].data());
  }

  async upsertRsvp(input: UpsertRsvpInput): Promise<RsvpRecord> {
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const ev = await this.getEventBySlug(input.eventId);
    const expireDate = ev?.expiresAt
      ? new Date(ev.expiresAt)
      : computeExpiresAtDate(nowDate);
    const expiresAt = expireDate.toISOString();

    const rsvpsCol = this.db.collection(this.eventsCol).doc(input.eventId).collection('rsvps');

    if (input.editToken) {
      const existing = await this.getRsvpByEditToken(input.eventId, input.editToken);
      if (existing) {
        const updated: RsvpRecord = {
          ...existing,
          guestName: input.guestName,
          contact: input.contact,
          status: input.status,
          companionsCount: input.companionsCount,
          dietaryNotes: input.dietaryNotes,
          updatedAt: now,
        };
        await rsvpsCol.doc(existing.id).set({
          ...updated,
          ttlExpireAt: Timestamp.fromDate(expireDate),
        });
        return updated;
      }
    }

    const id = crypto.randomBytes(8).toString('hex');
    const editToken = generateSecretToken(16);
    const record: RsvpRecord = {
      id,
      eventId: input.eventId,
      editToken,
      guestName: input.guestName,
      contact: input.contact,
      status: input.status,
      companionsCount: input.companionsCount,
      dietaryNotes: input.dietaryNotes,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };

    await rsvpsCol.doc(id).set({
      ...record,
      ttlExpireAt: Timestamp.fromDate(expireDate),
    });
    return record;
  }

  async deleteRsvp(eventId: string, rsvpId: string): Promise<boolean> {
    const docRef = this.db
      .collection(this.eventsCol)
      .doc(eventId)
      .collection('rsvps')
      .doc(rsvpId);
    const snap = await docRef.get();
    if (!snap.exists) return false;
    await docRef.delete();
    return true;
  }

  // --- Super Admin Metrics & Cleanup (> 6 mesi) ---

  async getAdminMetrics(): Promise<AdminPlatformMetrics> {
    const [usersSnap, eventsSnap] = await Promise.all([
      this.db.collection(this.usersCol).get(),
      this.db.collection(this.eventsCol).get(),
    ]);

    const users = usersSnap.docs.map((d) => this.mapUser(d.data()));
    const events = eventsSnap.docs.map((d) => this.mapEvent(d.data()));

    const cutoffIso = new Date(
      Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    const usageMap = new Map<string, AdminUserUsageRow>();
    let estimatedTotalBytes = 0;
    let totalRsvps = 0;
    let expiredEventsCount = 0;

    for (const u of users) {
      const uBytes = estimateBytes({ ...u, passwordHash: '***' });
      estimatedTotalBytes += uBytes;
      usageMap.set(u.id, {
        userId: u.id,
        email: u.email,
        displayName: u.displayName,
        communityName: u.communityName,
        authProvider: u.authProvider,
        createdAt: u.createdAt,
        eventsCount: 0,
        rsvpsCount: 0,
        olderThanSixMonthsCount: 0,
        estimatedBytes: uBytes,
      });
    }

    for (const ev of events) {
      const rsvps = await this.listRsvps(ev.id);
      totalRsvps += rsvps.length;

      const evBytes =
        estimateBytes(ev) + rsvps.reduce((acc, item) => acc + estimateBytes(item), 0);
      estimatedTotalBytes += evBytes;

      const isOld = ev.createdAt < cutoffIso;
      if (isOld) expiredEventsCount++;

      let bucket = usageMap.get(ev.ownerId);
      if (!bucket) {
        bucket = {
          userId: ev.ownerId,
          email: ev.ownerEmail || 'account-eliminato',
          displayName: ev.ownerEmail || 'Utente precedente',
          communityName: ev.community || '',
          authProvider: 'local',
          createdAt: ev.createdAt,
          eventsCount: 0,
          rsvpsCount: 0,
          olderThanSixMonthsCount: 0,
          estimatedBytes: 0,
        };
        usageMap.set(ev.ownerId, bucket);
      }

      bucket.eventsCount += 1;
      bucket.rsvpsCount += rsvps.length;
      if (isOld) bucket.olderThanSixMonthsCount += 1;
      bucket.estimatedBytes += evBytes;
    }

    const usersBreakdown = Array.from(usageMap.values()).sort(
      (a, b) => b.eventsCount - a.eventsCount || b.estimatedBytes - a.estimatedBytes
    );

    return {
      totalUsers: users.length,
      totalEvents: events.length,
      totalRsvps,
      expiredEventsCount,
      estimatedTotalBytes,
      freeTierQuotaBytes: FREE_TIER_QUOTA_BYTES,
      usersBreakdown,
    };
  }

  async cleanupOldEvents(olderThanDays = RETENTION_DAYS): Promise<CleanupResult> {
    const cutoffIso = new Date(
      Date.now() - olderThanDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const oldSnap = await this.db
      .collection(this.eventsCol)
      .where('createdAt', '<', cutoffIso)
      .get();

    if (oldSnap.empty) {
      return { deletedEvents: 0, deletedRsvps: 0, cutoffIso };
    }

    let deletedRsvps = 0;
    for (const doc of oldSnap.docs) {
      deletedRsvps += await this.deleteEventAndRsvpsById(doc.id);
    }

    return {
      deletedEvents: oldSnap.size,
      deletedRsvps,
      cutoffIso,
    };
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
const FIRESTORE_DOC_OVERHEAD_BYTES = 320; // overhead medio documento + indici Firestore

function computeExpiresAtIso(fromDate = new Date(), days = RETENTION_DAYS): string {
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

function estimateBytes(obj: unknown): number {
  return Buffer.byteLength(JSON.stringify(obj), 'utf-8') + FIRESTORE_DOC_OVERHEAD_BYTES;
}

export class SQLiteEventStore implements EventStore {
  private db: DatabaseSync;

  constructor(dbPath = './data/inviti.sqlite') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        community_name TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL DEFAULT '',
        auth_provider TEXT NOT NULL DEFAULT 'local',
        created_at TEXT NOT NULL,
        last_login_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'legacy',
        owner_email TEXT NOT NULL DEFAULT '',
        manage_token TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        community TEXT NOT NULL DEFAULT '',
        event_date TEXT NOT NULL,
        event_end_date TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL,
        location_url TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        rsvp_deadline TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_events_manage_token ON events(manage_token);

      CREATE TABLE IF NOT EXISTS rsvps (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        edit_token TEXT NOT NULL,
        guest_name TEXT NOT NULL,
        contact TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('yes', 'maybe', 'no')),
        companions_count INTEGER NOT NULL DEFAULT 0,
        dietary_notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_rsvps_event_id ON rsvps(event_id);
      CREATE INDEX IF NOT EXISTS idx_rsvps_edit_token ON rsvps(event_id, edit_token);
    `);

    // Migrazione leggera se il file SQLite era già stato creato nella versione precedente
    const eventCols = (
      this.db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (!eventCols.includes('owner_id')) {
      this.db.exec("ALTER TABLE events ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'legacy';");
    }
    if (!eventCols.includes('owner_email')) {
      this.db.exec("ALTER TABLE events ADD COLUMN owner_email TEXT NOT NULL DEFAULT '';");
    }
    if (!eventCols.includes('expires_at')) {
      this.db.exec("ALTER TABLE events ADD COLUMN expires_at TEXT NOT NULL DEFAULT '';");
    }

    const rsvpCols = (
      this.db.prepare('PRAGMA table_info(rsvps)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (!rsvpCols.includes('expires_at')) {
      this.db.exec("ALTER TABLE rsvps ADD COLUMN expires_at TEXT NOT NULL DEFAULT '';");
    }

    this.db.exec('CREATE INDEX IF NOT EXISTS idx_events_owner_id ON events(owner_id);');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at);');
  }

  private mapUser(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      communityName: String(row.community_name ?? ''),
      passwordHash: String(row.password_hash ?? ''),
      authProvider: (String(row.auth_provider || 'local') as 'local' | 'google'),
      createdAt: String(row.created_at),
      lastLoginAt: String(row.last_login_at),
    };
  }

  private mapEvent(row: Record<string, unknown>): EventRecord {
    const createdAt = String(row.created_at);
    const expiresAt =
      String(row.expires_at || '') || computeExpiresAtIso(new Date(createdAt));
    return {
      id: String(row.id),
      ownerId: String(row.owner_id ?? 'legacy'),
      ownerEmail: String(row.owner_email ?? ''),
      manageToken: String(row.manage_token),
      title: String(row.title),
      category: String(row.category),
      community: String(row.community ?? ''),
      eventDate: String(row.event_date),
      eventEndDate: String(row.event_end_date ?? ''),
      location: String(row.location),
      locationUrl: String(row.location_url ?? ''),
      description: String(row.description ?? ''),
      rsvpDeadline: String(row.rsvp_deadline ?? ''),
      createdAt,
      expiresAt,
    };
  }

  private mapRsvp(row: Record<string, unknown>): RsvpRecord {
    const createdAt = String(row.created_at);
    const expiresAt =
      String(row.expires_at || '') || computeExpiresAtIso(new Date(createdAt));
    return {
      id: String(row.id),
      eventId: String(row.event_id),
      editToken: String(row.edit_token),
      guestName: String(row.guest_name),
      contact: String(row.contact ?? ''),
      status: String(row.status) as RsvpStatus,
      companionsCount: Number(row.companions_count ?? 0),
      dietaryNotes: String(row.dietary_notes ?? ''),
      createdAt,
      updatedAt: String(row.updated_at ?? createdAt),
      expiresAt,
    };
  }

  // --- Utenti ---

  async createLocalUser(input: CreateLocalUserInput): Promise<UserRecord> {
    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const email = input.email.trim().toLowerCase();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, community_name, password_hash, auth_provider, created_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, 'local', ?, ?)`
      )
      .run(id, email, input.displayName, input.communityName, input.passwordHash, now, now);

    return {
      id,
      email,
      displayName: input.displayName,
      communityName: input.communityName,
      passwordHash: input.passwordHash,
      authProvider: 'local',
      createdAt: now,
      lastLoginAt: now,
    };
  }

  async upsertGoogleUser(input: UpsertGoogleUserInput): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.getUserByEmail(email);
    const now = new Date().toISOString();

    if (existing) {
      this.db
        .prepare('UPDATE users SET last_login_at = ?, display_name = ? WHERE id = ?')
        .run(now, input.displayName || existing.displayName, existing.id);
      return {
        ...existing,
        displayName: input.displayName || existing.displayName,
        lastLoginAt: now,
      };
    }

    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO users (
          id, email, display_name, community_name, password_hash, auth_provider, created_at, last_login_at
        ) VALUES (?, ?, ?, '', '', 'google', ?, ?)`
      )
      .run(id, email, input.displayName, now, now);

    return {
      id,
      email,
      displayName: input.displayName,
      communityName: '',
      passwordHash: '',
      authProvider: 'google',
      createdAt: now,
      lastLoginAt: now,
    };
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalized) as Record<string, unknown> | undefined;
    return row ? this.mapUser(row) : null;
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown> | undefined;
    return row ? this.mapUser(row) : null;
  }

  async touchUserLogin(userId: string): Promise<void> {
    this.db
      .prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
      .run(new Date().toISOString(), userId);
  }

  // --- Inviti ---

  async createEvent(
    input: CreateEventInput,
    owner: { ownerId: string; ownerEmail: string } = { ownerId: 'legacy', ownerEmail: '' }
  ): Promise<EventRecord> {
    let id = generateSlug(input.title);
    while (await this.getEventBySlug(id)) {
      id = generateSlug(input.title);
    }
    const manageToken = generateSecretToken(18);
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = computeExpiresAtIso(now);

    this.db
      .prepare(
        `INSERT INTO events (
          id, owner_id, owner_email, manage_token, title, category, community,
          event_date, event_end_date, location, location_url,
          description, rsvp_deadline, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        owner.ownerId,
        owner.ownerEmail,
        manageToken,
        input.title,
        input.category,
        input.community,
        input.eventDate,
        input.eventEndDate,
        input.location,
        input.locationUrl,
        input.description,
        input.rsvpDeadline,
        createdAt,
        expiresAt
      );

    return {
      id,
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      manageToken,
      ...input,
      createdAt,
      expiresAt,
    };
  }

  async listEventsByOwner(ownerId: string): Promise<EventWithSummary[]> {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE owner_id = ? ORDER BY created_at DESC')
      .all(ownerId) as Record<string, unknown>[];

    const result: EventWithSummary[] = [];
    for (const row of rows) {
      const ev = this.mapEvent(row);
      const rsvps = await this.listRsvps(ev.id);
      result.push({
        ...ev,
        stats: computeEventStats(rsvps),
      });
    }
    return result;
  }

  async getEventBySlug(slug: string): Promise<EventRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM events WHERE id = ?')
      .get(slug) as Record<string, unknown> | undefined;
    return row ? this.mapEvent(row) : null;
  }

  async getEventByManageToken(manageToken: string): Promise<EventRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM events WHERE manage_token = ?')
      .get(manageToken) as Record<string, unknown> | undefined;
    return row ? this.mapEvent(row) : null;
  }

  async updateEvent(manageToken: string, input: UpdateEventInput): Promise<EventRecord | null> {
    const existing = await this.getEventByManageToken(manageToken);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE events
         SET title = ?, category = ?, community = ?, event_date = ?, event_end_date = ?,
             location = ?, location_url = ?, description = ?, rsvp_deadline = ?
         WHERE manage_token = ?`
      )
      .run(
        input.title,
        input.category,
        input.community,
        input.eventDate,
        input.eventEndDate,
        input.location,
        input.locationUrl,
        input.description,
        input.rsvpDeadline,
        manageToken
      );

    return this.getEventByManageToken(manageToken);
  }

  async deleteEvent(manageToken: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM events WHERE manage_token = ?')
      .run(manageToken);
    return Number(res.changes) > 0;
  }

  // --- RSVP ---

  async listRsvps(eventId: string): Promise<RsvpRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM rsvps WHERE event_id = ? ORDER BY created_at DESC')
      .all(eventId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRsvp(r));
  }

  async getRsvpByEditToken(eventId: string, editToken: string): Promise<RsvpRecord | null> {
    if (!editToken) return null;
    const row = this.db
      .prepare('SELECT * FROM rsvps WHERE event_id = ? AND edit_token = ?')
      .get(eventId, editToken) as Record<string, unknown> | undefined;
    return row ? this.mapRsvp(row) : null;
  }

  async upsertRsvp(input: UpsertRsvpInput): Promise<RsvpRecord> {
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const ev = await this.getEventBySlug(input.eventId);
    const expiresAt = ev?.expiresAt || computeExpiresAtIso(nowDate);

    if (input.editToken) {
      const existing = await this.getRsvpByEditToken(input.eventId, input.editToken);
      if (existing) {
        this.db
          .prepare(
            `UPDATE rsvps
             SET guest_name = ?, contact = ?, status = ?, companions_count = ?, dietary_notes = ?, updated_at = ?
             WHERE id = ? AND event_id = ?`
          )
          .run(
            input.guestName,
            input.contact,
            input.status,
            input.companionsCount,
            input.dietaryNotes,
            now,
            existing.id,
            input.eventId
          );
        return {
          ...existing,
          guestName: input.guestName,
          contact: input.contact,
          status: input.status,
          companionsCount: input.companionsCount,
          dietaryNotes: input.dietaryNotes,
          updatedAt: now,
        };
      }
    }

    const id = crypto.randomBytes(8).toString('hex');
    const editToken = generateSecretToken(16);

    this.db
      .prepare(
        `INSERT INTO rsvps (
          id, event_id, edit_token, guest_name, contact,
          status, companions_count, dietary_notes, created_at, updated_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.eventId,
        editToken,
        input.guestName,
        input.contact,
        input.status,
        input.companionsCount,
        input.dietaryNotes,
        now,
        now,
        expiresAt
      );

    return {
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
  }

  async deleteRsvp(eventId: string, rsvpId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM rsvps WHERE id = ? AND event_id = ?')
      .run(rsvpId, eventId);
    return Number(res.changes) > 0;
  }

  // --- Super Admin Metrics & Cleanup (> 6 mesi) ---

  async getAdminMetrics(): Promise<AdminPlatformMetrics> {
    const userRows = (
      this.db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<
        string,
        unknown
      >[]
    ).map((r) => this.mapUser(r));

    const eventRows = (
      this.db.prepare('SELECT * FROM events ORDER BY created_at DESC').all() as Record<
        string,
        unknown
      >[]
    ).map((r) => this.mapEvent(r));

    const rsvpRows = (
      this.db.prepare('SELECT * FROM rsvps').all() as Record<string, unknown>[]
    ).map((r) => this.mapRsvp(r));

    const rsvpsByEvent = new Map<string, RsvpRecord[]>();
    for (const r of rsvpRows) {
      const list = rsvpsByEvent.get(r.eventId) || [];
      list.push(r);
      rsvpsByEvent.set(r.eventId, list);
    }

    const cutoffIso = new Date(
      Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    const usageMap = new Map<string, AdminUserUsageRow>();
    let estimatedTotalBytes = 0;

    for (const u of userRows) {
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

    let expiredEventsCount = 0;

    for (const ev of eventRows) {
      const evRsvps = rsvpsByEvent.get(ev.id) || [];
      const evBytes =
        estimateBytes(ev) + evRsvps.reduce((acc, item) => acc + estimateBytes(item), 0);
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
      bucket.rsvpsCount += evRsvps.length;
      if (isOld) bucket.olderThanSixMonthsCount += 1;
      bucket.estimatedBytes += evBytes;
    }

    const usersBreakdown = Array.from(usageMap.values()).sort(
      (a, b) => b.eventsCount - a.eventsCount || b.estimatedBytes - a.estimatedBytes
    );

    return {
      totalUsers: userRows.length,
      totalEvents: eventRows.length,
      totalRsvps: rsvpRows.length,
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

    const oldEvents = this.db
      .prepare('SELECT id FROM events WHERE created_at < ?')
      .all(cutoffIso) as Array<{ id: string }>;

    if (oldEvents.length === 0) {
      return { deletedEvents: 0, deletedRsvps: 0, cutoffIso };
    }

    let deletedRsvps = 0;
    const countRsvpStmt = this.db.prepare(
      'SELECT COUNT(*) as cnt FROM rsvps WHERE event_id = ?'
    );
    const delEventStmt = this.db.prepare('DELETE FROM events WHERE id = ?');

    for (const ev of oldEvents) {
      const cntRow = countRsvpStmt.get(ev.id) as { cnt: number } | undefined;
      deletedRsvps += Number(cntRow?.cnt ?? 0);
      delEventStmt.run(ev.id);
    }

    return {
      deletedEvents: oldEvents.length,
      deletedRsvps,
      cutoffIso,
    };
  }

  close(): void {
    this.db.close();
  }
}

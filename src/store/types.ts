export type RsvpStatus = 'yes' | 'maybe' | 'no';

export const EVENT_CATEGORIES = [
  'Convivenza',
  'Celebrazione',
  'Agape',
  'Annuncio',
  'Incontro di comunità',
  'Pellegrinaggio',
  'Altro',
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const RETENTION_DAYS = 180; // 6 mesi

export interface UserRecord {
  id: string;
  email: string; // email o username normalizzato lowercase
  displayName: string;
  communityName: string;
  passwordHash: string; // scrypt hash (vuoto se solo Google Sign-In)
  authProvider: 'local' | 'google';
  createdAt: string;
  lastLoginAt: string;
}

export interface CreateLocalUserInput {
  email: string;
  displayName: string;
  communityName: string;
  passwordHash: string;
}

export interface UpsertGoogleUserInput {
  email: string;
  displayName: string;
}

export interface EventRecord {
  id: string; // slug univoco es. "convivenza-avvento-a8f2"
  ownerId: string; // ID utente proprietario (isolamento multi-comunità)
  ownerEmail: string;
  manageToken: string; // token segreto per gestione (/g/<token>)
  title: string;
  category: string;
  community: string;
  eventDate: string; // ISO local datetime YYYY-MM-DDTHH:mm
  eventEndDate: string; // ISO local datetime opzionale
  location: string;
  locationUrl: string;
  description: string;
  rsvpDeadline: string; // YYYY-MM-DD opzionale
  createdAt: string;
  expiresAt: string; // ISO timestamp per pulizia automatica dopo 6 mesi (Firestore TTL + job periodico)
}

export interface CreateEventInput {
  title: string;
  category: string;
  community: string;
  eventDate: string;
  eventEndDate: string;
  location: string;
  locationUrl: string;
  description: string;
  rsvpDeadline: string;
}

export interface UpdateEventInput extends CreateEventInput {}

export interface RsvpRecord {
  id: string;
  eventId: string;
  editToken: string; // token privato per modificare la propria risposta dallo stesso browser
  guestName: string;
  contact: string;
  status: RsvpStatus;
  companionsCount: number;
  dietaryNotes: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string; // ISO timestamp ereditato per TTL 6 mesi
}

export interface UpsertRsvpInput {
  eventId: string;
  guestName: string;
  contact: string;
  status: RsvpStatus;
  companionsCount: number;
  dietaryNotes: string;
  editToken?: string;
}

export interface EventStats {
  totalResponses: number;
  yesResponses: number;
  maybeResponses: number;
  noResponses: number;
  confirmedPeople: number; // somma di (1 + companionsCount) per status === 'yes'
  maybePeople: number; // somma di (1 + companionsCount) per status === 'maybe'
  dietaryCount: number; // quante adesioni (yes/maybe) hanno note/esigenze alimentari
}

export interface EventWithSummary extends EventRecord {
  stats: EventStats;
}

export interface AdminUserUsageRow {
  userId: string;
  email: string;
  displayName: string;
  communityName: string;
  authProvider: string;
  createdAt: string;
  eventsCount: number;
  rsvpsCount: number;
  olderThanSixMonthsCount: number;
  estimatedBytes: number;
}

export interface AdminPlatformMetrics {
  totalUsers: number;
  totalEvents: number;
  totalRsvps: number;
  expiredEventsCount: number; // più vecchi di 6 mesi
  estimatedTotalBytes: number;
  freeTierQuotaBytes: number; // 1 GiB Cloud Firestore Always Free
  usersBreakdown: AdminUserUsageRow[];
}

export interface CleanupResult {
  deletedEvents: number;
  deletedRsvps: number;
  cutoffIso: string;
}

export interface EventStore {
  // Utenti / Responsabili di comunità
  createLocalUser(input: CreateLocalUserInput): Promise<UserRecord>;
  upsertGoogleUser(input: UpsertGoogleUserInput): Promise<UserRecord>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  touchUserLogin(userId: string): Promise<void>;

  // Inviti isolati per proprietario
  createEvent(
    input: CreateEventInput,
    owner?: { ownerId: string; ownerEmail: string }
  ): Promise<EventRecord>;
  listEventsByOwner(ownerId: string): Promise<EventWithSummary[]>;
  getEventBySlug(slug: string): Promise<EventRecord | null>;
  getEventByManageToken(manageToken: string): Promise<EventRecord | null>;
  updateEvent(manageToken: string, input: UpdateEventInput): Promise<EventRecord | null>;
  deleteEvent(manageToken: string): Promise<boolean>;

  // Adesioni RSVP
  listRsvps(eventId: string): Promise<RsvpRecord[]>;
  getRsvpByEditToken(eventId: string, editToken: string): Promise<RsvpRecord | null>;
  upsertRsvp(input: UpsertRsvpInput): Promise<RsvpRecord>;
  deleteRsvp(eventId: string, rsvpId: string): Promise<boolean>;

  // Super Admin: statistiche consumo, utenti e pulizia > 6 mesi
  getAdminMetrics(): Promise<AdminPlatformMetrics>;
  cleanupOldEvents(olderThanDays?: number): Promise<CleanupResult>;
}

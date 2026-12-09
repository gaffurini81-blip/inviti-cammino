import {
  EVENT_CATEGORIES,
  type CreateEventInput,
  type RsvpStatus,
  type UpsertRsvpInput,
} from './store/types.js';

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

function cleanString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidIsoDateOrDateTime(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(val);
}

function isSafeHttpUrl(val: string): boolean {
  if (!val) return true;
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface RegisterInputData {
  email: string;
  displayName: string;
  communityName: string;
  password: string;
}

export function validateRegistrationInput(
  raw: Record<string, unknown>
): ValidationResult<RegisterInputData> {
  const email = cleanString(raw.email, 140).toLowerCase();
  if (!email || email.length < 4 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Inserisci un indirizzo email valido.' };
  }

  const displayName = cleanString(raw.displayName, 100);
  if (displayName.length < 2) {
    return { ok: false, error: 'Inserisci il tuo nome o quello del responsabile.' };
  }

  const communityName = cleanString(raw.communityName, 140);
  const password = typeof raw.password === 'string' ? raw.password : '';
  if (password.length < 6) {
    return { ok: false, error: 'Scegli una password di almeno 6 caratteri.' };
  }
  if (password.length > 128) {
    return { ok: false, error: 'La password è troppo lunga.' };
  }

  return {
    ok: true,
    data: {
      email,
      displayName,
      communityName,
      password,
    },
  };
}

export function validateEventInput(raw: Record<string, unknown>): ValidationResult<CreateEventInput> {
  const title = cleanString(raw.title, 140);
  if (title.length < 3) {
    return { ok: false, error: 'Inserisci un titolo per l’evento (almeno 3 caratteri).' };
  }

  const rawCategory = cleanString(raw.category, 60);
  const category = (EVENT_CATEGORIES as readonly string[]).includes(rawCategory)
    ? rawCategory
    : 'Incontro di comunità';

  const community = cleanString(raw.community, 140);
  const eventDate = cleanString(raw.eventDate, 25);
  if (!eventDate || !isValidIsoDateOrDateTime(eventDate)) {
    return { ok: false, error: 'Inserisci una data e un orario di inizio validi.' };
  }

  const eventEndDate = cleanString(raw.eventEndDate, 25);
  if (eventEndDate && !isValidIsoDateOrDateTime(eventEndDate)) {
    return { ok: false, error: 'Il formato della data/ora di fine non è valido.' };
  }
  if (eventEndDate && eventEndDate < eventDate) {
    return { ok: false, error: 'La data/ora di fine non può precedere quella di inizio.' };
  }

  const location = cleanString(raw.location, 180);
  if (location.length < 2) {
    return { ok: false, error: 'Inserisci il luogo dell’evento.' };
  }

  const locationUrl = cleanString(raw.locationUrl, 500);
  if (!isSafeHttpUrl(locationUrl)) {
    return {
      ok: false,
      error: 'Il link della mappa deve essere un indirizzo web valido (https://...).',
    };
  }

  const description = cleanString(raw.description, 2500);
  const rsvpDeadline = cleanString(raw.rsvpDeadline, 25);
  if (rsvpDeadline && !isValidIsoDateOrDateTime(rsvpDeadline)) {
    return { ok: false, error: 'La data di scadenza adesioni non è valida.' };
  }

  return {
    ok: true,
    data: {
      title,
      category,
      community,
      eventDate,
      eventEndDate,
      location,
      locationUrl,
      description,
      rsvpDeadline,
    },
  };
}

export function validateRsvpInput(
  eventId: string,
  raw: Record<string, unknown>
): ValidationResult<UpsertRsvpInput> {
  const guestName = cleanString(raw.guestName, 120);
  if (guestName.length < 2) {
    return {
      ok: false,
      error: 'Inserisci il tuo nome o quello della tua famiglia (almeno 2 caratteri).',
    };
  }

  const rawStatus = cleanString(raw.status, 10) as RsvpStatus;
  if (!['yes', 'maybe', 'no'].includes(rawStatus)) {
    return { ok: false, error: 'Seleziona se partecipi (Sì, Forse o Non posso).' };
  }

  const parsedCompanions = Number.parseInt(String(raw.companionsCount ?? '0'), 10);
  const companionsCount =
    rawStatus === 'no' || Number.isNaN(parsedCompanions)
      ? 0
      : Math.min(25, Math.max(0, parsedCompanions));

  const contact = cleanString(raw.contact, 140);
  const dietaryNotes = cleanString(raw.dietaryNotes, 600);
  const editToken = cleanString(raw.editToken, 80) || undefined;

  return {
    ok: true,
    data: {
      eventId,
      guestName,
      contact,
      status: rawStatus,
      companionsCount,
      dietaryNotes,
      editToken,
    },
  };
}

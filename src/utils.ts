import crypto from 'node:crypto';
import type { EventRecord, EventStats, RsvpRecord, RsvpStatus } from './store/types.js';

export function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateSlug(title: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  const suffix = crypto.randomBytes(3).toString('hex'); // 6 hex chars
  return `${base || 'invito'}-${suffix}`;
}

export function generateSecretToken(bytes = 18): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function formatStorageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const ITALIAN_MONTHS = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];

const ITALIAN_WEEKDAYS = [
  'Domenica',
  'Lunedì',
  'Martedì',
  'Mercoledì',
  'Giovedì',
  'Venerdì',
  'Sabato',
];

function parseLocalDateTime(iso: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  hasTime: boolean;
} | null {
  if (!iso) return null;
  const match = iso
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: match[4] !== undefined ? Number(match[4]) : 0,
    minute: match[5] !== undefined ? Number(match[5]) : 0,
    hasTime: match[4] !== undefined,
  };
}

export function formatItalianDateTime(iso: string): string {
  const parsed = parseLocalDateTime(iso);
  if (!parsed) return iso;
  const utcDate = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const weekday = ITALIAN_WEEKDAYS[utcDate.getUTCDay()];
  const monthName = ITALIAN_MONTHS[parsed.month - 1] ?? '';
  const datePart = `${weekday} ${parsed.day} ${monthName} ${parsed.year}`;
  if (!parsed.hasTime) return datePart;
  const hh = String(parsed.hour).padStart(2, '0');
  const mm = String(parsed.minute).padStart(2, '0');
  return `${datePart}, ore ${hh}:${mm}`;
}

export function formatItalianShortDate(iso: string): string {
  const parsed = parseLocalDateTime(iso);
  if (!parsed) return iso;
  const monthName = ITALIAN_MONTHS[parsed.month - 1] ?? '';
  return `${parsed.day} ${monthName} ${parsed.year}`;
}

export function formatEventDateRange(startIso: string, endIso?: string): string {
  const startFormatted = formatItalianDateTime(startIso);
  if (!endIso) return startFormatted;
  const start = parseLocalDateTime(startIso);
  const end = parseLocalDateTime(endIso);
  if (!start || !end) return `${startFormatted} – ${formatItalianDateTime(endIso)}`;

  const sameDay =
    start.year === end.year && start.month === end.month && start.day === end.day;
  if (sameDay && end.hasTime) {
    const hh = String(end.hour).padStart(2, '0');
    const mm = String(end.minute).padStart(2, '0');
    return `${startFormatted} – ${hh}:${mm}`;
  }
  return `${startFormatted} → ${formatItalianDateTime(endIso)}`;
}

export function isDeadlinePassed(deadlineIso: string): boolean {
  if (!deadlineIso) return false;
  const parsed = parseLocalDateTime(deadlineIso);
  if (!parsed) return false;
  // Scadenza inclusiva fino alle 23:59 del giorno indicato (fuso italiano Europe/Rome approssimato o UTC+1/+2)
  const deadlineEnd = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day, 23, 59, 59)
  );
  return Date.now() > deadlineEnd.getTime() + 2 * 60 * 60 * 1000;
}

/**
 * Un invito è considerato "attivo" se la data odierna (fuso italiano Europe/Rome)
 * è al massimo 2 giorni successiva alla data dell'evento (oggi <= data_evento + 2 giorni).
 */
export function isEventActive(eventDateIso: string, now = new Date()): boolean {
  const parsed = parseLocalDateTime(eventDateIso);
  if (!parsed) return true;
  const cutoffDate = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + 2));
  const cutoffYmd = cutoffDate.toISOString().slice(0, 10);
  const todayRomeYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return todayRomeYmd <= cutoffYmd;
}

export function computeEventStats(rsvps: RsvpRecord[]): EventStats {
  let yesResponses = 0;
  let maybeResponses = 0;
  let noResponses = 0;
  let confirmedPeople = 0;
  let maybePeople = 0;
  let dietaryCount = 0;

  for (const r of rsvps) {
    const partySize = 1 + Math.max(0, r.companionsCount || 0);
    if (r.status === 'yes') {
      yesResponses++;
      confirmedPeople += partySize;
      if (r.dietaryNotes.trim()) dietaryCount++;
    } else if (r.status === 'maybe') {
      maybeResponses++;
      maybePeople += partySize;
      if (r.dietaryNotes.trim()) dietaryCount++;
    } else {
      noResponses++;
    }
  }

  return {
    totalResponses: rsvps.length,
    yesResponses,
    maybeResponses,
    noResponses,
    confirmedPeople,
    maybePeople,
    dietaryCount,
  };
}

export function statusLabel(status: RsvpStatus): string {
  switch (status) {
    case 'yes':
      return 'Partecipo';
    case 'maybe':
      return 'Forse';
    case 'no':
      return 'Non posso';
  }
}

export function buildWhatsAppInviteText(event: EventRecord, inviteUrl: string): string {
  const lines: string[] = [];
  lines.push('La pace! Siete invitati a:');
  lines.push(`*${event.title}*`);
  if (event.community) {
    lines.push(`_${event.community}_`);
  }
  lines.push('');
  lines.push(`Data: ${formatEventDateRange(event.eventDate, event.eventEndDate)}`);
  lines.push(`Luogo: ${event.location}`);
  if (event.rsvpDeadline) {
    lines.push(`Adesioni entro: ${formatItalianShortDate(event.rsvpDeadline)}`);
  }
  lines.push('');
  lines.push('Per confermare la presenza (e indicare accompagnatori o esigenze alimentari) aprite questo link:');
  lines.push(inviteUrl);
  return lines.join('\n');
}

export function buildWhatsAppSummaryText(
  event: EventRecord,
  rsvps: RsvpRecord[],
  stats: EventStats
): string {
  const lines: string[] = [];
  lines.push(`*Riepilogo adesioni — ${event.title}*`);
  if (event.community) lines.push(`${event.community}`);
  lines.push(`${formatItalianDateTime(event.eventDate)} · ${event.location}`);
  lines.push('');
  lines.push(`• *Persone confermate*: ${stats.confirmedPeople} (${stats.yesResponses} nuclei/adesioni)`);
  if (stats.maybeResponses > 0) {
    lines.push(`• *In forse*: ${stats.maybePeople} persone (${stats.maybeResponses} adesioni)`);
  }
  lines.push(`• *Non presenti*: ${stats.noResponses}`);

  const confirmed = rsvps.filter((r) => r.status === 'yes');
  if (confirmed.length > 0) {
    lines.push('');
    lines.push('*Elenco confermati:*');
    for (const r of confirmed) {
      const total = 1 + r.companionsCount;
      const peopleTag = total > 1 ? ` (${total} pers.)` : '';
      const noteTag = r.dietaryNotes.trim() ? ` — _${r.dietaryNotes.trim()}_` : '';
      lines.push(`- ${r.guestName}${peopleTag}${noteTag}`);
    }
  }

  const maybes = rsvps.filter((r) => r.status === 'maybe');
  if (maybes.length > 0) {
    lines.push('');
    lines.push('*In forse:*');
    for (const r of maybes) {
      const total = 1 + r.companionsCount;
      const peopleTag = total > 1 ? ` (${total} pers.)` : '';
      const noteTag = r.dietaryNotes.trim() ? ` — _${r.dietaryNotes.trim()}_` : '';
      lines.push(`- ${r.guestName}${peopleTag}${noteTag}`);
    }
  }

  return lines.join('\n');
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  // Prevent CSV formula injection in spreadsheet softwares
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatExcelDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(d)
      .replace(',', '');
  } catch {
    return iso;
  }
}

export function buildRsvpsCsv(rsvps: RsvpRecord[]): string {
  const DELIMITER = ';'; // Standard separatore colonne per Microsoft Excel in italiano
  const headers = [
    'Nome / Famiglia',
    'Stato',
    'Accompagnatori',
    'Totale Persone',
    'Note / Esigenze Alimentari',
    'Contatto',
    'Data Risposta',
  ];
  const rows = [headers.map(escapeCsvCell).join(DELIMITER)];

  for (const r of rsvps) {
    const totalPeople = r.status === 'no' ? 0 : 1 + r.companionsCount;
    rows.push(
      [
        r.guestName,
        statusLabel(r.status),
        r.status === 'no' ? 0 : r.companionsCount,
        totalPeople,
        r.dietaryNotes,
        r.contact,
        formatExcelDate(r.updatedAt || r.createdAt),
      ]
        .map(escapeCsvCell)
        .join(DELIMITER)
    );
  }
  // Prepend UTF-8 BOM so Microsoft Excel opens accented Italian characters properly
  return '\uFEFF' + rows.join('\r\n');
}

export function buildIcsCalendar(event: EventRecord, inviteUrl: string): string {
  const start = parseLocalDateTime(event.eventDate);
  if (!start) return '';
  const end = parseLocalDateTime(event.eventEndDate);

  const fmt = (p: NonNullable<typeof start>, addHours = 0) => {
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour + addHours, p.minute, 0));
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(
      d.getUTCHours()
    )}${pad(d.getUTCMinutes())}00`;
  };

  const dtStart = fmt(start, 0);
  const dtEnd = end ? fmt(end, 0) : fmt(start, 2);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const cleanText = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');

  const descParts = [event.description, `Link invito: ${inviteUrl}`].filter(Boolean).join('\n\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Inviti Cammino//IT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.id}@inviti-cammino`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${cleanText(event.title)}`,
    `LOCATION:${cleanText(event.location)}`,
    `DESCRIPTION:${cleanText(descParts)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

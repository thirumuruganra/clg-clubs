import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function getClubIconUrl(club) {
  if (!club) return '';

  const iconUrl = typeof club.icon_url === 'string' ? club.icon_url.trim() : '';
  if (iconUrl) return iconUrl;

  const logoUrl = typeof club.logo_url === 'string' ? club.logo_url.trim() : '';
  if (logoUrl) return logoUrl;

  const adminPicture = typeof club.admin_picture === 'string' ? club.admin_picture.trim() : '';
  if (adminPicture) return adminPicture;

  return '';
}

export function getInstagramUrl(club) {
  const handle = club.instagram_handle
    .replace(/^@/, '')
    .replace(/^https?:\/\/(www\.)?instagram\.com\//, '')
    .replace(/\/$/, '');

  return `https://www.instagram.com/${handle}`;
}

export async function getShortEventLink(eventId) {
  const fallbackUrl = `${window.location.origin}/event?id=${eventId}`;
  try {
    const res = await fetch(`/api/events/${eventId}/short-link`, { method: 'POST' });
    if (!res.ok) return fallbackUrl;
    const data = await res.json();
    if (!data.short_code) return fallbackUrl;
    return `${window.location.origin}/e/${data.short_code}`;
  } catch {
    return fallbackUrl;
  }
}

// FastAPI sends `detail` as a string, or as a list of field errors when validation fails.
export function getErrorMessage(data, fallback) {
  const detail = data?.detail;
  if (typeof detail === 'string' && detail) return detail;

  const { msg, loc } = (Array.isArray(detail) && detail[0]) || {};
  if (!msg) return fallback;
  // Our own validators already name the field.
  if (msg.startsWith('Value error, ')) return msg.replace('Value error, ', '');
  const field = String(loc?.at(-1) || 'Error').replaceAll('_', ' ');
  return `${field.charAt(0).toUpperCase()}${field.slice(1)}: ${msg}`;
}

export function getClubInitial(club) {
  const name = typeof club?.name === 'string' ? club.name.trim() : '';
  return name ? name.charAt(0).toUpperCase() : 'C';
}

export function getPersonInitial(person) {
  const source = typeof person?.name === 'string' && person.name.trim() ? person.name : person?.email;
  const trimmed = typeof source === 'string' ? source.trim() : '';
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

export function eventMatchesSearch(event, rawQuery, fields = ['title', 'description', 'keywords']) {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return true;

  return fields
    .map((field) => event?.[field])
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(query));
}

export function formatEventMonthDay(iso) {
  if (!iso) return { month: '', day: '' };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { month: '', day: '' };
  return {
    month: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: date.getDate(),
  };
}

const warmedPosterUrls = new Set();

function appendPosterResourceHint(posterUrl, rel) {
  if (typeof document === 'undefined') return;

  const selector = `link[data-poster-hint="${posterUrl}"][rel="${rel}"]`;
  if (document.head.querySelector(selector)) return;

  const link = document.createElement('link');
  link.rel = rel;
  link.as = 'image';
  link.href = posterUrl;
  link.dataset.posterHint = posterUrl;
  document.head.appendChild(link);
}

export function warmPosterImageCache(rawUrl) {
  const posterUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!posterUrl || warmedPosterUrls.has(posterUrl)) return;

  appendPosterResourceHint(posterUrl, 'prefetch');
  warmedPosterUrls.add(posterUrl);
}

export function warmPosterCacheForEvents(events = [], limit = 4) {
  events
    .map((event) => event?.image_url)
    .filter(Boolean)
    .slice(0, limit)
    .forEach((posterUrl) => warmPosterImageCache(posterUrl));
}

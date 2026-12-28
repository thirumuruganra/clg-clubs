// Shared by the create and edit event forms.

export const EVENT_CATEGORIES = [
  { label: 'Tech', value: 'TECH', icon: 'computer' },
  { label: 'Non-Tech', value: 'NON_TECH', icon: 'palette' },
];

export const DESCRIPTION_WORD_LIMIT = 100;
const POSTER_MAX_SIZE_MB = 2;

export const countWords = (value = '') => {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

const pad = (value) => String(value).padStart(2, '0');

const formatLocalDateTimeForApi = (dateValue) => {
  if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) return null;

  const year = dateValue.getFullYear();
  const month = pad(dateValue.getMonth() + 1);
  const day = pad(dateValue.getDate());
  const hours = pad(dateValue.getHours());
  const minutes = pad(dateValue.getMinutes());
  const seconds = pad(dateValue.getSeconds());
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
};

export const parseApiDateTime = (rawValue) => {
  if (!rawValue) return null;

  const normalized = String(rawValue).replace('Z', '').split('.')[0];
  const match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const hours = Number(match[4]);
    const minutes = Number(match[5]);
    const seconds = Number(match[6] || 0);
    const localDate = new Date(year, month, day, hours, minutes, seconds);
    return Number.isNaN(localDate.getTime()) ? null : localDate;
  }

  const fallback = new Date(rawValue);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
};

// Times for an event created from a calendar day: 10 to 11, or from the next full hour if 10 has passed today.
export const defaultEventTimes = (day, now = new Date()) => {
  const start = new Date(day);
  start.setHours(10, 0, 0, 0);
  if (start.toDateString() === now.toDateString() && start <= now) start.setHours(now.getHours() + 1);
  return { start_time: start, end_time: new Date(start.getTime() + 60 * 60 * 1000) };
};

export const getEventFormError = (form) => {
  if (!form.start_time || !form.end_time) return 'Please choose both start and end date/time.';
  if (form.end_time <= form.start_time) return 'End time must be after start time.';
  if (countWords(form.description) > DESCRIPTION_WORD_LIMIT) return `Description must be ${DESCRIPTION_WORD_LIMIT} words or fewer.`;
  return '';
};

export const toEventBody = (form) => ({
  ...form,
  start_time: formatLocalDateTimeForApi(form.start_time),
  end_time: formatLocalDateTimeForApi(form.end_time),
});

// Enter submits, except in the description (new line), on buttons, and when the date picker used the key.
export const submitOnEnter = (event) => {
  if (event.defaultPrevented) return;
  if (event.key !== 'Enter' || event.shiftKey) return;
  if (['TEXTAREA', 'BUTTON'].includes(event.target.tagName)) return;

  event.preventDefault();
  event.currentTarget.requestSubmit();
};

const compressPoster = async (posterFile) => {
  const { default: imageCompression } = await import('browser-image-compression');
  const compressed = await imageCompression(posterFile, {
    maxSizeMB: POSTER_MAX_SIZE_MB,
    maxWidthOrHeight: 1920,
    useWebWorker: true,
    initialQuality: 0.8,
    fileType: posterFile.type,
  });

  if (compressed.size > POSTER_MAX_SIZE_MB * 1024 * 1024) {
    throw new Error(`Compressed poster must be ${POSTER_MAX_SIZE_MB} MB or smaller.`);
  }

  return compressed;
};

const uploadImage = (url, file, name) => {
  const body = new FormData();
  body.append('file', file, name);
  return fetch(url, { method: 'POST', body });
};

// Runs after the event is saved. Returns one message for each image that failed.
export const saveEventImages = async (eventId, { posterFile, paymentQrFile, removePaymentQr = false }) => {
  const posterUrl = `/api/events/${eventId}/poster`;
  const paymentQrUrl = `/api/events/${eventId}/payment-qr`;
  const errors = [];

  const attempt = async (label, failMessage, sendRequest) => {
    try {
      const response = await sendRequest();
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || failMessage);
      }
    } catch (err) {
      errors.push(`${label}: ${err?.message || failMessage}`);
    }
  };

  if (posterFile) {
    await attempt('poster', 'Poster upload failed.', async () => {
      const compressed = await compressPoster(posterFile);
      return uploadImage(posterUrl, compressed, compressed.name || posterFile.name || 'event-poster');
    });
  }
  if (paymentQrFile) {
    await attempt('payment QR', 'Payment QR upload failed.', () => uploadImage(paymentQrUrl, paymentQrFile, paymentQrFile.name || 'payment-qr'));
  } else if (removePaymentQr) {
    await attempt('payment QR', 'Payment QR removal failed.', () => fetch(paymentQrUrl, { method: 'DELETE' }));
  }
  return errors;
};

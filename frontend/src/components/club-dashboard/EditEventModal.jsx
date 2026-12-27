import React, { Suspense, lazy, useState } from 'react';
import { Button } from '../ui/button';
import { EventPosterFallback } from '../ui/event-poster-fallback';
import { FileDropzone } from '../ui/file-dropzone';
import { IconButton } from '../ui/icon-button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';
import { Toast } from '../ui/toast';
import { EVENT_CATEGORIES, getEventFormError, parseApiDateTime, saveEventImages, submitOnEnter, toEventBody } from '../../lib/eventForm';
import { useImagePicker } from '../../lib/useImagePicker';
import { getErrorMessage } from '../../lib/utils';
import { DescriptionWordCount, EventCheckbox } from './event-form-fields';

const LazyDatePicker = lazy(() => import('./LazyDatePicker'));

// Reads `event` only when it opens; closing it discards the changes and chosen images.
const EditEventModal = ({ event, onClose, onSaved }) => {
  const [form, setForm] = useState(() => ({
    title: event.title || '',
    description: event.description || '',
    location: event.location || '',
    start_time: parseApiDateTime(event.start_time),
    end_time: parseApiDateTime(event.end_time),
    tag: event.tag || 'TECH',
    image_url: event.image_url,
    keywords: event.keywords || '',
    payment_link: event.payment_link || '',
    payment_qr_url: event.payment_qr_url || '',
    is_paid: event.is_paid || false,
    registration_fees: event.registration_fees || '',
    collect_feedback: event.collect_feedback || false,
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const poster = useImagePicker({ label: 'Poster', onError: setError });
  const paymentQr = useImagePicker({ label: 'Payment QR', onError: setError });

  const setField = (field, value) => setForm((previous) => ({ ...previous, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const formError = getEventFormError(form);
    setError(formError);
    if (formError) return;

    setSaving(true);
    try {
      const body = toEventBody(form);
      delete body.payment_qr_url;
      // Only "Remove existing poster" sets ''. Otherwise leave the poster alone: it may have changed since this list loaded.
      if (body.image_url !== '') delete body.image_url;

      const res = await fetch(`/api/events/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        onSaved(await saveEventImages(event.id, {
          posterFile: poster.file,
          paymentQrFile: form.is_paid ? paymentQr.file : null,
          // Only when "Remove existing payment QR" was clicked: a co-admin may have added one since this list loaded.
          removePaymentQr: Boolean(event.payment_qr_url) && !form.payment_qr_url,
        }));
      } else {
        setError(getErrorMessage(await res.json(), 'Failed to update event.'));
      }
    } catch {
      setError('Error updating event.');
    }
    finally { setSaving(false); }
  };

  const handleKeyDown = (e) => {
    // The date picker already handled this key, for example Escape to close itself.
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    submitOnEnter(e);
  };

  return (
    <div className="fixed inset-y-0 left-0 right-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 safe-area-y lg:left-64" onClick={onClose}>
      <div className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-lg border border-border-subtle dark:border-border-strong overflow-y-auto modal-panel" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-6 border-b border-border-subtle dark:border-border-strong">
          <h2 className="text-xl font-bold">Edit Event</h2>
          <IconButton ariaLabel="Close edit event dialog" onClick={onClose} size="sm">
            <span className="material-symbols-outlined text-[20px]">close</span>
          </IconButton>
        </div>
        <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} className="p-6 space-y-4">
          {error ? <Toast tone="error" title="Could not save event" description={error} /> : null}
          <div>
            <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_title" required>Event Title</Label>
            <Input id="edit_event_title" type="text" required value={form.title} onChange={(e) => setField('title', e.target.value)} className="border-none" />
          </div>
          <div>
            <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_description">Short Description (max 100 words)</Label>
            <Textarea
              id="edit_event_description"
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              rows={3}
              className="border-none"
            />
            <DescriptionWordCount description={form.description} />
          </div>
          <div>
            <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_keywords">Keywords (comma separated)</Label>
            <Input id="edit_event_keywords" type="text" value={form.keywords} onChange={(e) => setField('keywords', e.target.value)}
              placeholder="e.g. workshop, python, machine learning"
              className="border-none" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary">Start Time</Label>
              <Suspense fallback={<Skeleton className="h-11 w-full rounded-xl" />}>
                <LazyDatePicker
                  selected={form.start_time}
                  onChange={(date) => setField('start_time', date)}
                  placeholderText="Select start date and time"
                />
              </Suspense>
            </div>
            <div>
              <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary">End Time</Label>
              <Suspense fallback={<Skeleton className="h-11 w-full rounded-xl" />}>
                <LazyDatePicker
                  selected={form.end_time}
                  onChange={(date) => setField('end_time', date)}
                  placeholderText="Select end date and time"
                  minDate={form.start_time || undefined}
                />
              </Suspense>
            </div>
          </div>
          <div>
            <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_location">Location</Label>
            <Input id="edit_event_location" type="text" value={form.location} onChange={(e) => setField('location', e.target.value)} className="border-none" />
          </div>
          <EventCheckbox
            id="edit_is_paid"
            label="Is this a paid event?"
            checked={form.is_paid}
            onChange={(checked) => setField('is_paid', checked)}
          />

          {form.is_paid && (
            <div className="space-y-4">
              <div>
                <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_registration_fees">Registration Fees</Label>
                <Input id="edit_event_registration_fees" type="text" value={form.registration_fees || ""} onChange={(e) => setField('registration_fees', e.target.value)}
                  placeholder="e.g. ₹500"
                  className="border-none" />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary" htmlFor="edit_event_payment_link">Payment Link (Optional)</Label>
                <Input id="edit_event_payment_link" type="url" value={form.payment_link || ""} onChange={(e) => setField('payment_link', e.target.value)}
                  placeholder="e.g. https://rzp.io/l/..."
                  className="border-none" />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary">Payment QR (Optional)</Label>
                <FileDropzone
                  {...paymentQr.dropzoneProps}
                  buttonLabel="Choose Payment QR"
                  buttonIcon="qr_code_2"
                  hint="or drag and drop a QR image here"
                  emptyLabel={form.payment_qr_url ? 'Using existing payment QR' : 'No payment QR selected'}
                />
                {paymentQr.preview || form.payment_qr_url ? (
                  <div className="mt-3 w-full max-w-40 overflow-hidden rounded-lg border border-border-subtle bg-white dark:border-border-strong dark:bg-[#0f1720]">
                    <img
                      src={paymentQr.preview || form.payment_qr_url}
                      alt={paymentQr.preview ? 'Updated payment QR preview' : 'Current payment QR'}
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : null}
                {form.payment_qr_url && !paymentQr.file ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setField('payment_qr_url', '')}
                    className="mt-2 h-8 px-0 text-xs font-semibold text-danger hover:bg-transparent hover:text-danger/80"
                  >
                    Remove existing payment QR
                  </Button>
                ) : null}
              </div>
            </div>
          )}
          <EventCheckbox
            id="edit_collect_feedback"
            label="Collect feedback from attendees"
            checked={form.collect_feedback}
            onChange={(checked) => setField('collect_feedback', checked)}
          />
          <div>
            <Label className="mb-2 block text-xs text-text-secondary dark:text-text-dark-secondary">Category</Label>
            <div className="flex gap-3">
              {EVENT_CATEGORIES.map(tag => (
                <button key={tag.value} type="button" onClick={() => setField('tag', tag.value)}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border transition-all ${
                    form.tag === tag.value
                      ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border-subtle dark:border-border-strong text-text-secondary dark:text-text-dark-secondary hover:border-text-secondary'
                  }`}>
                  <span className="material-symbols-outlined text-[18px]">{tag.icon}</span>
                  {tag.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label className="mb-1 block text-xs text-text-secondary dark:text-text-dark-secondary">Replace Event Poster (optional)</Label>
            <FileDropzone
              {...poster.dropzoneProps}
              buttonLabel="Choose Poster"
              emptyLabel="No new file selected"
            />
            <div className="mt-3 w-full max-w-52 aspect-4/5 rounded-lg border border-border-subtle dark:border-border-strong overflow-hidden bg-[#0f1720]">
              {poster.preview || form.image_url ? (
                <img
                  src={poster.preview || form.image_url}
                  alt={poster.preview ? 'Updated poster preview' : 'Current poster'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <EventPosterFallback title={form.title} size="compact" />
              )}
            </div>
            {form.image_url && !poster.file && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setField('image_url', '')}
                className="mt-2 h-8 px-0 text-xs font-semibold text-danger hover:bg-transparent hover:text-danger/80"
              >
                Remove existing poster
              </Button>
            )}
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
              {!saving && <span className="material-symbols-outlined text-[18px]">check</span>}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditEventModal;

import React from 'react';
import DatePicker from './LazyDatePicker';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Toast } from '../ui/toast';
import { FileDropzone } from '../ui/file-dropzone';
import { EVENT_CATEGORIES, submitOnEnter } from '../../lib/eventForm';
import { DescriptionWordCount, EventCheckbox } from './event-form-fields';

const CreateEventTab = ({
  createError,
  newEvent,
  setNewEvent,
  handleCreateEvent,
  creating,
  setActiveTab,
  poster,
  paymentQr,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="dashboard-hero hero-bleed hero-bleed-tab mb-8 py-6 sm:py-8 lg:mb-12">
        <div className="enter-rise-settle relative z-10 mx-auto max-w-4xl">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="kicker-label border-white/30 bg-white/10 text-white">Publishing Console</span>
              <h1 className="mt-4 font-display text-3xl font-bold text-white sm:text-4xl">Create New Event</h1>
              <p className="mt-2 max-w-2xl text-white/82">Publish a complete event with schedule, poster, and registration setup in one flow.</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setActiveTab('dashboard')}
              className="w-full shrink-0 whitespace-nowrap bg-white/12 text-white hover:bg-white/20 sm:w-auto"
            >
              <span className="material-symbols-outlined icon-sm">arrow_back</span>
              Back to Overview
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl">
        <form onSubmit={handleCreateEvent} onKeyDown={submitOnEnter} className="space-y-4 sm:space-y-6">
          {createError ? <Toast tone="error" title="Unable to create event" description={createError} /> : null}

          <section className="feature-card space-y-4 p-4 sm:p-6">
            <h2 className="text-xl font-bold text-text-primary">Basic Details</h2>
            <div>
              <Label className="mb-1 block" htmlFor="create-event-title" required>Event Title</Label>
              <Input id="create-event-title" type="text" required value={newEvent.title} onChange={(event) => setNewEvent((previous) => ({ ...previous, title: event.target.value }))}
                placeholder="e.g. Winter Coding Bootcamp"
                />
            </div>
            <div>
              <Label className="mb-1 block" htmlFor="create-event-description">Short Description (max 100 words)</Label>
              <Textarea id="create-event-description" value={newEvent.description} onChange={(event) => setNewEvent((previous) => ({ ...previous, description: event.target.value }))}
                placeholder="Describe the event..."
                rows={3}
              />
              <DescriptionWordCount description={newEvent.description} />
            </div>
            <div>
              <Label className="mb-1 block" htmlFor="create-event-keywords">Keywords (comma separated)</Label>
              <Input id="create-event-keywords" type="text" value={newEvent.keywords} onChange={(event) => setNewEvent((previous) => ({ ...previous, keywords: event.target.value }))}
                placeholder="e.g. workshop, python, machine learning"
              />
            </div>
          </section>

          <section className="feature-card space-y-4 p-4 sm:p-6">
            <h2 className="text-xl font-bold text-text-primary">Schedule & Venue</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block">Date & Start</Label>
                <DatePicker
                  selected={newEvent.start_time}
                  onChange={(date) => setNewEvent((previous) => ({ ...previous, start_time: date }))}
                  placeholderText="Select start date and time"
                />
              </div>
              <div>
                <Label className="mb-1 block">End Time</Label>
                <DatePicker
                  selected={newEvent.end_time}
                  onChange={(date) => setNewEvent((previous) => ({ ...previous, end_time: date }))}
                  placeholderText="Select end date and time"
                  minDate={newEvent.start_time || undefined}
                />
              </div>
            </div>
            <div>
              <Label className="mb-1 block">Category Tag</Label>
              <div className="flex gap-2">
                {EVENT_CATEGORIES.map((tag) => (
                  <button key={tag.value} type="button" onClick={() => setNewEvent((previous) => ({ ...previous, tag: tag.value }))}
                    className={`flex flex-1 items-center justify-center rounded-xl border h-12 text-sm font-medium transition-all ${
                      newEvent.tag === tag.value
                        ? 'border-primary bg-primary text-white'
                        : 'border-border-subtle text-text-secondary hover:border-primary/40 hover:bg-surface-muted hover:text-primary dark:border-border-strong dark:text-text-dark-secondary'
                    }`}>
                    <span className="material-symbols-outlined mr-1 icon-sm">{tag.icon}</span>
                    {tag.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label className="mb-1 block" htmlFor="create-event-location">Location</Label>
              <div className="flex h-12 items-center gap-2 rounded-xl border border-border-subtle bg-surface-muted px-4">
                <span className="material-symbols-outlined icon-sm text-text-secondary">location_on</span>
                <Input id="create-event-location" type="text" value={newEvent.location} onChange={(event) => setNewEvent((previous) => ({ ...previous, location: event.target.value }))}
                  placeholder="Add location"
                  className="h-full border-none bg-transparent px-0 py-0 shadow-none focus-visible:ring-0"
                />
              </div>
            </div>
          </section>

          <section className="feature-card space-y-4 p-4 sm:p-6">
            <h2 className="text-xl font-bold text-text-primary">Poster & Registration</h2>
            <div>
              <Label className="mb-1 block">Event Poster (JPEG/PNG/WebP, up to 2 MB after compression)</Label>
              <FileDropzone
                {...poster.dropzoneProps}
                buttonLabel="Choose Poster"
              />
              {poster.preview && (
                <div className="mt-4 aspect-4/5 w-full max-w-52 overflow-hidden rounded-lg border border-border-subtle bg-[#0f1720] dark:border-border-strong">
                  <img src={poster.preview} alt="Poster preview" className="h-full w-full object-cover" />
                </div>
              )}
            </div>

            <EventCheckbox
              id="is_paid"
              label="This is a paid event"
              checked={newEvent.is_paid}
              onChange={(checked) => setNewEvent((previous) => ({ ...previous, is_paid: checked }))}
            />

            {newEvent.is_paid && (
              <div className="space-y-4 rounded-lg border border-border-subtle bg-surface-canvas/70 p-4 dark:border-border-strong dark:bg-surface-canvas/35">
                <div>
                  <Label className="mb-1 block" htmlFor="create-event-fees">Registration Fees</Label>
                  <div className="flex h-12 items-center gap-2 rounded-lg bg-surface-muted px-4">
                    <span className="material-symbols-outlined icon-sm text-text-secondary">payments</span>
                    <Input id="create-event-fees" type="text" value={newEvent.registration_fees || ''} onChange={(event) => setNewEvent((previous) => ({ ...previous, registration_fees: event.target.value }))}
                      placeholder="e.g. ₹500"
                      className="h-full border-none bg-transparent px-0 py-0 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
                <div>
                  <Label className="mb-1 block" htmlFor="create-event-payment-link">Payment Link (Optional)</Label>
                  <div className="flex h-12 items-center gap-2 rounded-lg bg-surface-muted px-4">
                    <span className="material-symbols-outlined icon-sm text-text-secondary">link</span>
                    <Input id="create-event-payment-link" type="url" value={newEvent.payment_link || ''} onChange={(event) => setNewEvent((previous) => ({ ...previous, payment_link: event.target.value }))}
                      placeholder="e.g. https://rzp.io/l/..."
                      className="h-full border-none bg-transparent px-0 py-0 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
                <div>
                  <Label className="mb-1 block">Payment QR (Optional)</Label>
                  <FileDropzone
                    {...paymentQr.dropzoneProps}
                    buttonLabel="Choose Payment QR"
                    buttonIcon="qr_code_2"
                    hint="or drag and drop a QR image here"
                  />
                  {paymentQr.preview && (
                    <div className="mt-4 w-full max-w-40 overflow-hidden rounded-lg border border-border-subtle bg-white dark:border-border-strong dark:bg-[#0f1720]">
                      <img src={paymentQr.preview} alt="Payment QR preview" className="h-full w-full object-contain" />
                    </div>
                  )}
                </div>
              </div>
            )}

            <EventCheckbox
              id="collect_feedback"
              label="Collect feedback from attendees"
              checked={newEvent.collect_feedback}
              onChange={(checked) => setNewEvent((previous) => ({ ...previous, collect_feedback: checked }))}
            />
          </section>

          <Button type="submit" disabled={creating} className="w-full text-sm font-semibold">
            {creating ? 'Publishing...' : 'Publish Event'}
          </Button>
        </form>
      </div>
    </div>
  );
};

export default CreateEventTab;

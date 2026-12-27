import React, { useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { FieldMessage } from '../ui/field-message';
import { FileDropzone } from '../ui/file-dropzone';
import { IconButton } from '../ui/icon-button';
import { getErrorMessage } from '../../lib/utils';

const MAX_PHOTOS = 8;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

async function compressPhoto(file) {
  try {
    const { default: imageCompression } = await import('browser-image-compression');
    return await imageCompression(file, {
      maxSizeMB: 0.5,
      maxWidthOrHeight: 1600,
      // The library's worker loads its script from a CDN, which our security headers block.
      useWebWorker: false,
      initialQuality: 0.8,
      fileType: 'image/jpeg',
    });
  } catch {
    throw new Error('Could not read this image. Try another one.');
  }
}

// Adds and removes photos right away, separately from the profile form's Save button.
export default function ClubPhotosManager({ clubId, initialPhotos }) {
  const [photos, setPhotos] = useState(initialPhotos);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);
  const inputRef = useRef(null);

  const run = async (action) => {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setProgress('');
    }
  };

  const addPhoto = (file) => {
    if (!file || progress) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      setError('Photo must be JPEG, PNG, or WebP.');
      return;
    }

    void run(async () => {
      setProgress('Preparing photo...');
      const compressed = await compressPhoto(file);

      setProgress('Uploading photo...');
      const data = new FormData();
      data.append('file', compressed, 'photo.jpg');
      const res = await fetch(`/api/clubs/${clubId}/photos`, { method: 'POST', body: data })
        .catch(() => { throw new Error('Photo upload failed. Check your connection and try again.'); });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(getErrorMessage(payload, 'Photo upload failed.'));
      setPhotos((previous) => [...previous, payload]);
    });
  };

  const removePhoto = (photo) => run(async () => {
    setProgress('Removing photo...');
    const res = await fetch(`/api/clubs/${clubId}/photos/${photo.id}`, { method: 'DELETE' })
      .catch(() => { throw new Error('Photo was not removed. Check your connection and try again.'); });
    // 404: already removed, maybe in another tab.
    if (!res.ok && res.status !== 404) {
      throw new Error(getErrorMessage(await res.json().catch(() => ({})), 'Photo was not removed.'));
    }
    setPhotos((previous) => previous.filter((item) => item.id !== photo.id));
  });

  return (
    <section aria-labelledby="club-photos-title" className="mt-12 space-y-4 border-t border-border-subtle pt-8 dark:border-border-strong">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="club-photos-title" className="text-xl font-semibold">Photos</h2>
          <span className="text-sm tabular-nums text-text-secondary">{photos.length} of {MAX_PHOTOS}</span>
        </div>
        <p className="mt-1 text-sm text-text-secondary">
          Shown on your club page. Photos are added and removed right away, without Save Changes.
        </p>
      </div>

      {photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative aspect-square overflow-hidden rounded-xl bg-surface-muted">
              <img src={photo.url} alt={`Club photo ${index + 1}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              <IconButton
                ariaLabel={`Remove photo ${index + 1}`}
                variant="soft"
                size="sm"
                className="absolute right-2 top-2"
                disabled={Boolean(progress)}
                onClick={() => setRemoveTarget(photo)}
              >
                <span className="material-symbols-outlined icon-sm" aria-hidden="true">delete</span>
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}

      {photos.length < MAX_PHOTOS ? (
        <FileDropzone
          dragActive={dragActive}
          onDragEnter={() => setDragActive(true)}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDragActive(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            addPhoto(event.dataTransfer.files?.[0]);
          }}
          inputRef={inputRef}
          onSelectFile={addPhoto}
          buttonLabel="Add photo"
          emptyLabel={progress || 'JPEG, PNG, or WebP'}
          hint="or drag and drop a photo here"
        />
      ) : (
        <p className="text-sm text-text-secondary">{progress || `You have all ${MAX_PHOTOS} photos. Remove one to add another.`}</p>
      )}
      <p role="status" className="sr-only">{progress}</p>
      <FieldMessage tone="error">{error}</FieldMessage>

      <AlertDialog open={Boolean(removeTarget)} onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove photo?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the photo from your club page and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void removePhoto(removeTarget)}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

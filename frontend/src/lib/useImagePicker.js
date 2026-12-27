import { useEffect, useRef, useState } from 'react';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_MAX_SIZE_MB = 2;

// Choose or drop one image, check it, and preview it. Spread `dropzoneProps` on a dropzone component.
// `onError` receives the message to show, or '' to clear it.
// `keepOnError`: a rejected file leaves the earlier choice in place instead of clearing it.
export function useImagePicker({ label, onError, maxSizeMB = Infinity, keepOnError = false }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef(null);
  const dragCounterRef = useRef(0);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const clear = () => {
    setFile(null);
    setPreview('');
  };

  const reject = (message) => {
    onError(message);
    if (!keepOnError) clear();
  };

  const selectFile = (selectedFile) => {
    if (!selectedFile) {
      if (!keepOnError) onError('');
      clear();
    } else if (!ALLOWED_TYPES.includes(selectedFile.type)) {
      reject(`${label} must be JPEG, PNG, or WebP.`);
    } else if (selectedFile.size > maxSizeMB * 1024 * 1024) {
      reject(`${label} must be ${maxSizeMB} MB or smaller.`);
    } else {
      onError('');
      setFile(selectedFile);
      setPreview(URL.createObjectURL(selectedFile));
    }
  };

  const endDrag = () => {
    dragCounterRef.current = 0;
    setDragActive(false);
  };

  const reset = () => {
    clear();
    endDrag();
    if (inputRef.current) inputRef.current.value = '';
  };

  return {
    file,
    preview,
    reset,
    openFilePicker: () => inputRef.current?.click(),
    dropzoneProps: {
      dragActive,
      inputRef,
      fileName: file?.name,
      onSelectFile: selectFile,
      onDragEnter: (event) => {
        event.preventDefault();
        dragCounterRef.current += 1;
        setDragActive(true);
      },
      onDragOver: (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (event) => {
        event.preventDefault();
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setDragActive(false);
      },
      onDrop: (event) => {
        event.preventDefault();
        endDrag();
        selectFile(event.dataTransfer.files?.[0]);
      },
    },
  };
}

export function useLogoUpload({ onError }) {
  const picker = useImagePicker({ label: 'Logo', onError, maxSizeMB: LOGO_MAX_SIZE_MB, keepOnError: true });

  const upload = async (clubId) => {
    const data = new FormData();
    data.append('file', picker.file, picker.file.name || 'club-logo');

    const res = await fetch(`/api/clubs/${clubId}/logo`, { method: 'POST', body: data });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.detail || 'Logo upload failed.');
    }
    return res.json();
  };

  return { ...picker, upload };
}

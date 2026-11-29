export interface CompressedDocumentPayload {
  fileName: string;
  fileSize: string;
  mimeType: string;
  fileContentBase64: string;
  previewDataUrl?: string;
  wasCompressed: boolean;
}

const MAX_IMAGE_DIMENSION = 1600;
const TARGET_COMPRESSED_BYTES = 350 * 1024;
const MAX_PDF_BYTES = 5 * 1024 * 1024;

export function formatDocumentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mimeType, quality));
}

/**
 * Compresses merchant KYC images (JPEG/PNG/WebP) directly in the browser before upload
 * so smartphone camera photos (4-12 MB) shrink to <= 350 KB crisp JPEG while keeping
 * PDF files intact (up to 5 MB).
 */
export async function compressMerchantDocument(file: File): Promise<CompressedDocumentPayload> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');

  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(`PDF "${file.name}" exceeds maximum 5 MB limit.`);
    }
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      fileName: file.name,
      fileSize: formatDocumentSize(file.size),
      mimeType: 'application/pdf',
      fileContentBase64: dataUrl,
      wasCompressed: false,
    };
  }

  const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lowerName);
  if (!isImage) {
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      fileName: file.name,
      fileSize: formatDocumentSize(file.size),
      mimeType: file.type || 'application/octet-stream',
      fileContentBase64: dataUrl,
      wasCompressed: false,
    };
  }

  try {
    const img = await loadImageElement(file);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(srcW, srcH, 1));
    const destW = Math.max(1, Math.round(srcW * scale));
    const destH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = destW;
    canvas.height = destH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D unavailable');
    }

    // White canvas background avoids dark artifacts when converting transparent PNGs to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, destW, destH);
    ctx.drawImage(img, 0, 0, destW, destH);

    let bestBlob: Blob | null = null;
    for (const quality of [0.82, 0.7, 0.56, 0.44]) {
      const candidate = await canvasToBlob(canvas, 'image/jpeg', quality);
      if (candidate) {
        bestBlob = candidate;
        if (candidate.size <= TARGET_COMPRESSED_BYTES) {
          break;
        }
      }
    }

    if (bestBlob && (bestBlob.size < file.size || scale < 1)) {
      const compressedDataUrl = await readBlobAsDataUrl(bestBlob);
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const compressedFileName = `${baseName}.jpg`;
      return {
        fileName: compressedFileName,
        fileSize: `${formatDocumentSize(bestBlob.size)} (compressed from ${formatDocumentSize(file.size)})`,
        mimeType: 'image/jpeg',
        fileContentBase64: compressedDataUrl,
        previewDataUrl: compressedDataUrl,
        wasCompressed: true,
      };
    }
  } catch {
    // Fall back safely to raw image data URL if browser blocks canvas decoding
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  return {
    fileName: file.name,
    fileSize: formatDocumentSize(file.size),
    mimeType: file.type || 'image/jpeg',
    fileContentBase64: rawDataUrl,
    previewDataUrl: rawDataUrl,
    wasCompressed: false,
  };
}

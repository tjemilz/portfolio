/**
 * Image URL helpers. The backend serves three versions of each photo through
 * /api/media/secure/<id>/: ?size=thumb (480 px WebP), ?size=display (1600 px WebP),
 * ?size=large (2560 px WebP) and the original (only when the gallery allows downloads).
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';

function base(image) {
  return image.secure_url ? `${API_BASE_URL}${image.secure_url.split('?')[0]}` : null;
}

export function thumbUrl(image) {
  const b = base(image);
  return b ? `${b}?size=thumb` : image.thumbnail_url || image.image_url || '';
}

export function displayUrl(image) {
  const b = base(image);
  return b ? `${b}?size=display` : image.image_url || image.thumbnail_url || '';
}

export function originalUrl(image) {
  return base(image) || image.image_url || '';
}

export function largeUrl(image) {
  const b = base(image);
  return b ? `${b}?size=large` : displayUrl(image);
}

export function srcSet(image) {
  return base(image) ? `${thumbUrl(image)} 480w, ${displayUrl(image)} 1600w, ${largeUrl(image)} 2560w` : undefined;
}

export function coverUrl(gallery) {
  return gallery?.cover_url ? `${API_BASE_URL}${gallery.cover_url}` : null;
}

/**
 * Downloads a file through the authenticated session and saves it with `filename`.
 */
export async function downloadFile(url, filename) {
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/zip': '.zip' }[blob.type] || '';
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = /\.[a-z0-9]{2,4}$/i.test(filename) ? filename : `${filename}${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export function downloadName(image, fallback = 'photo') {
  return (image.title || fallback).replace(/[^\w\- ]+/g, '').slice(0, 80) || fallback;
}

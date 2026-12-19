export const GALLERY_TYPES = [
  { value: 'BESTOF', label: 'Best Of' },
  { value: 'BW', label: 'Noir & Blanc' },
  { value: 'STREETS', label: 'Street Photography' },
  { value: 'EXPLORE', label: 'Exploration' },
  { value: 'PORTRAIT', label: 'Portrait' },
  { value: 'MARIAGE', label: 'Mariage' },
  { value: 'BAPTEME', label: 'Baptême' },
  { value: 'ANNIVERSAIRE', label: 'Anniversaire' },
  { value: 'FAMILLE', label: 'Famille' },
  { value: 'PROFESSIONNEL', label: 'Professionnel' },
  { value: 'EVENEMENT', label: 'Événement' },
  { value: 'OTHER', label: 'Autre' },
];

/**
 * Readable type of a gallery for public pages, or null when it adds nothing
 * (no type, "other", or the same words as the title).
 */
export function galleryTypeLabel(gallery) {
  const label = GALLERY_TYPES.find((t) => t.value === gallery?.gallery_type)?.label;
  if (!label || gallery.gallery_type === 'OTHER') return null;
  const title = (gallery.name || gallery.title || '').toLowerCase();
  return title === label.toLowerCase() ? null : label;
}

export function photoCount(n) {
  return `${n || 0} photo${n > 1 ? 's' : ''}`;
}

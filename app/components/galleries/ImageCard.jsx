'use client';

import { memo, useState } from 'react';
import { downloadFile, downloadName, originalUrl, srcSet, thumbUrl } from '../../lib/images';

/**
 * Single photo in a gallery grid: responsive WebP variants, reserved aspect ratio
 * (no layout shift), lazy loading, optional selection and download.
 */
function ImageCard({
  image,
  onClick,
  priority = false,
  showMetadata = false,
  allowDownload = true,
  isSelectionMode = false,
  isSelected = false,
  onToggleSelect,
  ratio: forcedRatio,
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  const handleDownload = async (e) => {
    e.stopPropagation();
    try {
      await downloadFile(originalUrl(image), downloadName(image));
    } catch (error) {
      console.error('Download failed:', error);
    }
  };

  const altText = image.title || image.alt || 'Photo de la galerie';
  const ratio = forcedRatio || (image.width && image.height ? `${image.width} / ${image.height}` : '3 / 2');

  if (hasError) {
    return (
      <div style={{ aspectRatio: ratio }} className="relative w-full bg-slate-grey/10 rounded-sm flex items-center justify-center">
        <p className="text-sm font-light text-slate-grey p-4">Image non disponible</p>
      </div>
    );
  }

  return (
    <div
      style={{ aspectRatio: ratio }}
      className={`
        group relative w-full overflow-hidden rounded-sm cursor-pointer bg-slate-grey/10
        ${isSelectionMode ? 'ring-2 ring-offset-2 transition-all' : ''}
        ${isSelected ? 'ring-accent' : 'ring-transparent'}
      `}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={isSelectionMode ? `Sélectionner ${altText}` : `Agrandir ${altText}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      {isSelectionMode && (
        <div
          className="absolute top-3 left-3 z-20"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.();
          }}
        >
          <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
            isSelected ? 'bg-accent border-accent' : 'bg-white/90 border-slate-grey/50 hover:border-accent'
          }`}>
            {isSelected && (
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            )}
          </div>
        </div>
      )}

      {!isLoaded && <div className="absolute inset-0 bg-gray-200 animate-pulse" />}

      {/* eslint-disable-next-line @next/next/no-img-element -- variants are already sized WebP */}
      <img
        src={thumbUrl(image)}
        srcSet={srcSet(image)}
        sizes="(max-width: 640px) 60vw, 40vw"
        width={image.width || undefined}
        height={image.height || undefined}
        alt={altText}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className={`absolute inset-0 w-full h-full object-cover image-hover transition-opacity duration-300 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
        onLoad={() => setIsLoaded(true)}
        onError={() => setHasError(true)}
      />

      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all duration-500" />

      {showMetadata && image.title && (
        <div className="absolute bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <h3 className="text-white text-sm font-medium truncate">{image.title}</h3>
        </div>
      )}

      <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transform translate-y-2 group-hover:translate-y-0 transition-all duration-300 flex gap-2">
        {allowDownload && (
          <button
            onClick={handleDownload}
            className="bg-white/95 rounded-full p-2.5 shadow-lg hover:bg-white transition-colors"
            title="Télécharger"
            aria-label="Télécharger"
          >
            <svg className="w-4 h-4 text-space-indigo" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
          </button>
        )}
        <div className="bg-white/95 rounded-full p-2.5 shadow-lg">
          <svg className="w-4 h-4 text-space-indigo" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
          </svg>
        </div>
      </div>
    </div>
  );
}

export default memo(ImageCard);

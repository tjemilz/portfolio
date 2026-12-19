'use client';

import { memo, useEffect, useRef, useState } from 'react';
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
  const imgRef = useRef(null);

  // Server-rendered images can finish loading before hydration, so onLoad never fires
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) setIsLoaded(true);
  }, []);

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
      <div style={{ aspectRatio: ratio }} className="relative flex w-full items-center justify-center bg-rule/50">
        <p className="label-caps p-4 text-graphite">Image indisponible</p>
      </div>
    );
  }

  return (
    <div
      style={{ aspectRatio: ratio }}
      className={`group relative w-full cursor-pointer overflow-hidden bg-rule/50 outline-offset-4 ${
        isSelectionMode && isSelected ? 'outline outline-1 outline-ink' : ''
      }`}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-pressed={isSelectionMode ? isSelected : undefined}
      aria-label={isSelectionMode ? `Sélectionner ${altText}` : `Agrandir ${altText}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      <img
        ref={imgRef}
        src={thumbUrl(image)}
        srcSet={srcSet(image)}
        sizes="(max-width: 640px) 60vw, 40vw"
        width={image.width || undefined}
        height={image.height || undefined}
        alt={altText}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className={`image-hover absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${isLoaded ? 'opacity-100' : 'opacity-0'} ${
          isSelectionMode && !isSelected ? 'opacity-70' : ''
        }`}
        onLoad={() => setIsLoaded(true)}
        onError={() => setHasError(true)}
      />

      {isSelectionMode && (
        <span
          className={`absolute left-3 top-3 z-10 flex h-5 w-5 items-center justify-center border transition-colors ${
            isSelected ? 'border-ink bg-ink' : 'border-paper bg-paper/30'
          }`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.();
          }}
          aria-hidden="true"
        >
          {isSelected && (
            <svg className="h-3 w-3 text-paper" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="square" strokeWidth={3} d="M5 13l4 4L19 7" />
            </svg>
          )}
        </span>
      )}

      {showMetadata && image.title && (
        <p className="label-caps absolute inset-x-0 bottom-0 bg-paper/90 px-4 py-3 text-ink opacity-0 transition-opacity duration-500 group-hover:opacity-100">
          {image.title}
        </p>
      )}

      {allowDownload && !isSelectionMode && (
        <button
          type="button"
          onClick={handleDownload}
          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center bg-paper/90 text-ink opacity-0 transition-opacity duration-500 hover:bg-paper focus-visible:opacity-100 group-hover:opacity-100"
          title="Télécharger"
          aria-label={`Télécharger ${altText}`}
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="square" strokeWidth={1.25} d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
          </svg>
        </button>
      )}
    </div>
  );
}

export default memo(ImageCard);

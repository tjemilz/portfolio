'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '../../providers/AuthProvider';
import ImageCard from './ImageCard';
import GalleryGridSkeleton from './GalleryGridSkeleton';
import { imagesApi } from '../../lib/api';

// Only loaded when opened: keeps the initial bundle small
const Lightbox = dynamic(() => import('./Lightbox'), { ssr: false });
const PrintRequestModal = dynamic(() => import('./PrintRequestModal'), { ssr: false });

const PAGE = 24;

// Width / height, clamped so a panorama or a very tall photo does not break a row
function aspectRatio(image) {
  const r = image.width && image.height ? image.width / image.height : 1.5;
  return Math.min(Math.max(r, 0.5), 3);
}
const MAX_ZIP = 50;

/**
 * GalleryGrid component displays a responsive grid of images
 * with optional lazy loading, lightbox functionality, and multi-select download.
 */
export default function GalleryGrid({ 
  images = [], 
  loading = false, 
  columns = { sm: 1, md: 2, lg: 3 },
  showLightbox = true,
  gallerySlug = '',
  allowMultiSelect = true,
  allowDownload = true,
}) {
  // Progressive rendering: large galleries mount PAGE cards at a time
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const sentinelRef = useRef(null);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [selectedImages, setSelectedImages] = useState(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || visibleCount >= images.length) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisibleCount((n) => Math.min(n + PAGE, images.length));
      },
      { rootMargin: '800px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, images.length]);

  const openLightbox = (index) => {
    if (showLightbox && !isSelectionMode) {
      setSelectedIndex(index);
      setLightboxOpen(true);
    }
  };

  const closeLightbox = () => {
    setLightboxOpen(false);
    setSelectedIndex(null);
  };

  const goToPrevious = () => {
    setSelectedIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  };

  const goToNext = () => {
    setSelectedIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
  };

  // Toggle selection mode
  const toggleSelectionMode = () => {
    setIsSelectionMode(!isSelectionMode);
    if (isSelectionMode) {
      setSelectedImages(new Set());
    }
  };

  // Toggle image selection
  const toggleImageSelection = (imageId) => {
    const newSelection = new Set(selectedImages);
    if (newSelection.has(imageId)) {
      newSelection.delete(imageId);
    } else {
      newSelection.add(imageId);
    }
    setSelectedImages(newSelection);
  };

  // Select/Deselect all images
  const toggleSelectAll = () => {
    if (selectedImages.size === images.length) {
      setSelectedImages(new Set());
    } else {
      setSelectedImages(new Set(images.map(img => img.id)));
    }
  };

  // Download selected images
  const handleDownloadSelected = async () => {
    if (selectedImages.size === 0) return;
    
    setIsDownloading(true);
    try {
      if (selectedImages.size > MAX_ZIP) {
        alert(`Sélectionnez ${MAX_ZIP} images au maximum par archive.`);
        return;
      }
      const blob = await imagesApi.downloadMultiple(Array.from(selectedImages));
      
      // Create download link
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${gallerySlug || 'images'}_selection.zip`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      // Reset selection
      setSelectedImages(new Set());
      setIsSelectionMode(false);
    } catch (error) {
      console.error('Download failed:', error);
      alert('Erreur lors du téléchargement. Veuillez réessayer.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePrintRequest = () => {
    if (selectedImages.size === 0) return;
    setPrintModalOpen(true);
  };

  if (loading) {
    return <GalleryGridSkeleton columns={columns} />;
  }

  if (!images || images.length === 0) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-slate-grey dark:text-slate-grey/80">
          Aucune image dans cette galerie
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Selection toolbar */}
      {allowMultiSelect && (
        <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-grey/20">
          <div className="flex items-center gap-4">
            <button
              onClick={toggleSelectionMode}
              className={`
                flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all
                ${isSelectionMode 
                  ? 'bg-accent text-white' 
                  : 'bg-slate-grey/10 text-slate-grey hover:bg-gray-200'
                }
              `}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {isSelectionMode ? 'Annuler la sélection' : 'Sélectionner'}
            </button>
            
            {isSelectionMode && (
              <>
                <button
                  onClick={toggleSelectAll}
                  className="text-sm text-accent hover:text-accent-hover transition-colors"
                >
                  {selectedImages.size === images.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                </button>
                <span className="text-sm text-slate-grey">
                  {selectedImages.size} image{selectedImages.size > 1 ? 's' : ''} sélectionnée{selectedImages.size > 1 ? 's' : ''}
                </span>
              </>
            )}
          </div>
          
          {isSelectionMode && selectedImages.size > 0 && (
            <div className="flex gap-3">
              {allowDownload && (
              <button
                onClick={handleDownloadSelected}
                disabled={isDownloading}
                className={`
                  flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium transition-all
                  ${
                    isDownloading 
                      ? 'bg-gray-300 text-slate-grey cursor-not-allowed' 
                      : 'bg-space-indigo text-white hover:bg-shadow-grey'
                  }
                `}
              >
                {isDownloading ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Téléchargement...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Télécharger ({selectedImages.size})
                  </>
                )}
              </button>
              )}
              
              {isAuthenticated && (
                <button
                  onClick={handlePrintRequest}
                  className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium transition-all bg-accent text-white hover:bg-accent-hover"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                      d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                  </svg>
                  Demander une impression ({selectedImages.size})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/*
        Justified rows: each photo's width is proportional to its aspect ratio, so all
        photos of a row share the same height and the row is filled edge to edge
        (no gaps under landscape photos, no cropping). --row-h is the target height.
        flex-grow is scaled by 100: a line whose factors sum below 1 would only
        distribute that fraction of its free space (lone portrait not filling the row).
      */}
      <div className="flex flex-wrap gap-2 md:gap-3 [--row-h:130px] sm:[--row-h:200px] lg:[--row-h:240px]">
        {images.slice(0, visibleCount).map((image, index) => {
          const ratio = aspectRatio(image);
          return (
          <div
            key={image.id || index}
            className="min-w-0 max-w-full"
            style={{ flexGrow: ratio * 100, flexBasis: `calc(var(--row-h) * ${ratio})` }}
          >
          <ImageCard
            image={image}
            ratio={ratio}
            onClick={() => isSelectionMode ? toggleImageSelection(image.id) : openLightbox(index)}
            priority={index < 3}
            allowDownload={allowDownload}
            isSelectionMode={isSelectionMode}
            isSelected={selectedImages.has(image.id)}
            onToggleSelect={() => toggleImageSelection(image.id)}
          />
          </div>
          );
        })}
        {/* Absorbs the free space of the last row so its photos keep the target height */}
        <div aria-hidden="true" style={{ flexGrow: 1e9, flexBasis: 0 }} />
      </div>
      {visibleCount < images.length && <div ref={sentinelRef} aria-hidden="true" className="h-px" />}

      {showLightbox && lightboxOpen && selectedIndex !== null && (
        <Lightbox
          images={images}
          currentIndex={selectedIndex}
          onClose={closeLightbox}
          onPrevious={goToPrevious}
          onNext={goToNext}
          gallerySlug={gallerySlug}
          allowDownload={allowDownload}
        />
      )}

      {/* Print Request Modal */}
      {printModalOpen && (
        <PrintRequestModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          selectedImages={images.filter(img => selectedImages.has(img.id))}
          gallerySlug={gallerySlug}
        />
      )}
    </>
  );
}

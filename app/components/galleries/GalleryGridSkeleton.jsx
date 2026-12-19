'use client';

// Mixed landscape / portrait placeholders, laid out like the justified grid
const RATIOS = [1.5, 0.67, 1.5, 1.33, 0.75, 1.5, 0.67, 1.78, 1.5];

export default function GalleryGridSkeleton({ count = 9 }) {
  return (
    <div className="flex flex-wrap gap-2 md:gap-3 [--row-h:130px] sm:[--row-h:200px] lg:[--row-h:240px]">
      {Array.from({ length: count }).map((_, index) => {
        const ratio = RATIOS[index % RATIOS.length];
        return (
          <div
            key={index}
            className="relative min-w-0 max-w-full bg-slate-grey/10 rounded-sm overflow-hidden animate-pulse"
            style={{ flexGrow: ratio * 100, flexBasis: `calc(var(--row-h) * ${ratio})`, aspectRatio: ratio }}
          />
        );
      })}
      <div aria-hidden="true" style={{ flexGrow: 1e9, flexBasis: 0 }} />
    </div>
  );
}

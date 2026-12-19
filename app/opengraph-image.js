import { ImageResponse } from 'next/og';

// Generated once at build time (static), replaces the missing /og-image.jpg
export const alt = 'Still24 - Portfolio photographique';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#25283d',
          color: '#fcfcfc',
          fontFamily: 'serif',
        }}
      >
        <div style={{ fontSize: 120, letterSpacing: 4 }}>Still24</div>
        <div style={{ fontSize: 36, marginTop: 24, color: '#d7dde0' }}>Portfolio photographique</div>
        <div style={{ width: 120, height: 4, background: '#a4031f', marginTop: 40 }} />
      </div>
    ),
    size,
  );
}

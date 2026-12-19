import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// Generated once at build time (static)
export const alt = 'Still24 - Photographie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const corner = (position) => ({
  position: 'absolute',
  width: 64,
  height: 64,
  borderColor: '#111111',
  borderStyle: 'solid',
  borderWidth: 0,
  ...position,
});

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), 'public', 'logo.png'));
  const logoSrc = `data:image/png;base64,${logo.toString('base64')}`;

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
          background: '#f7f5f1',
          position: 'relative',
        }}
      >
        <div style={corner({ top: 56, right: 56, borderTopWidth: 2, borderRightWidth: 2 })} />
        <div style={corner({ bottom: 56, left: 56, borderBottomWidth: 2, borderLeftWidth: 2 })} />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- satori image, not rendered in the DOM */}
        <img src={logoSrc} width={428} height={240} />
        <div style={{ marginTop: 48, fontSize: 22, letterSpacing: 10, color: '#6a6660' }}>PHOTOGRAPHIE</div>
      </div>
    ),
    size,
  );
}

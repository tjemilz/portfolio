import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
  ...nextVitals,
  {
    rules: {
      // images.unoptimized is set: next/image would add no optimisation over the
      // backend's pre-sized WebP variants, and blob previews cannot use it anyway
      '@next/next/no-img-element': 'off',
      // Client pages fetch on mount; kept visible as warnings until they move to server data
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    ignores: ['.next/**', 'node_modules/**', 'backend/**', 'out/**'],
  },
];

export default config;

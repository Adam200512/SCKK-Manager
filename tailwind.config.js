/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    // A paletta a See City logóból jön: grafit, jelzőpiros, fehér.
    // A zöld / sárga / világospiros kizárólag állapotot jelöl.
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      white: '#ffffff',
      black: '#000000',
      ink: '#151617',      // ablakkeret, legmélyebb felület
      ground: '#1b1d1e',   // munkaterület
      panel: '#242627',    // panelek
      raised: '#2f3234',   // hover, kijelölt elem
      line: '#36393b',     // elválasztók
      edge: '#54595c',     // beviteli mezők kerete
      fg: '#f3f3f1',
      soft: '#c5c9cb',
      muted: '#9ba1a4',
      brand: { DEFAULT: '#d8131b', hover: '#b90e15' },
      ok: '#7cc295',
      warn: '#e6b04c',
      bad: '#ff8078',
    },
    fontFamily: {
      sans: ['Barlow', 'Segoe UI', 'sans-serif'],
      display: ['Barlow Condensed', 'Barlow', 'Segoe UI', 'sans-serif'],
    },
    fontSize: {
      xs: ['13px', '18px'],
      sm: ['14px', '20px'],
      base: ['15px', '22px'],
      lg: ['18px', '24px'],
      xl: ['24px', '28px'],
      '2xl': ['34px', '36px'],
      '3xl': ['48px', '48px'],
      '4xl': ['72px', '68px'],
    },
    borderRadius: { none: '0', sm: '2px', DEFAULT: '3px', full: '9999px' },
  },
  plugins: [],
};

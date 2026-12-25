/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // The driver's chosen neon colour, set in useSettings.js
        paint: 'rgb(var(--paint) / <alpha-value>)',
        ground: '#05080c',
        panel: '#0c131b',
        raised: '#16212d',
        edge: '#263646',
        ink: '#edf6f9',
        dim: '#9db0bf',
        stop: '#ffc83d',
        alert: '#ff4757',
      },
      fontFamily: {
        hud: ['"Barlow Condensed"', '"Arial Narrow"', 'sans-serif'],
        sans: ['Barlow', 'system-ui', 'sans-serif'],
      },
      screens: {
        // Phone lying in a car mount, or any wide window: instruments go beside the map
        side: { raw: '(min-width: 900px), (orientation: landscape) and (max-height: 560px)' },
        low: { raw: '(max-height: 560px)' },
      },
    },
  },
  plugins: [],
};

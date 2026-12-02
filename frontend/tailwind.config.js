/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // RAREMEDIA palette. Use these names instead of raw hex values in components.
      colors: {
        brand: { 50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 500: '#2563eb', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 950: '#101b35' },
        ink: '#101b35',        // deep navy: headings, primary text, dark surfaces
        muted: '#64748b',      // secondary text
        canvas: '#f7f8fc',     // soft page background
        accent: { 50: '#fffbeb', 100: '#fef3c7', 400: '#fbbf24', 500: '#f59e0b', 600: '#d97706' },   // amber
        sale: '#e83d55',
        success: '#16a34a',
        line: '#e9edf5',       // hairline borders
      },
      fontFamily: { sans: ['DM Sans', 'system-ui', 'sans-serif'], display: ['Manrope', 'system-ui', 'sans-serif'] },
      boxShadow: {
        soft: '0 12px 35px rgba(16, 27, 53, .07)',
        card: '0 1px 2px rgba(16, 27, 53, .04), 0 8px 24px rgba(16, 27, 53, .06)',
        lift: '0 18px 44px rgba(16, 27, 53, .13)',
        bar: '0 -6px 24px rgba(16, 27, 53, .08)',
      },
      borderRadius: { card: '18px' },
      keyframes: {
        'toast-in': { from: { opacity: '0', transform: 'translateY(12px) scale(.98)' }, to: { opacity: '1', transform: 'translateY(0) scale(1)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'drawer-in': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'sheet-in': { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        pop: { '0%': { transform: 'scale(1)' }, '40%': { transform: 'scale(1.35)' }, '100%': { transform: 'scale(1)' } },
      },
      animation: {
        'toast-in': 'toast-in .22s ease-out both',
        'fade-in': 'fade-in .2s ease-out both',
        'drawer-in': 'drawer-in .24s ease-out both',
        'sheet-in': 'sheet-in .24s ease-out both',
        pop: 'pop .35s ease-out',
      },
    },
  },
  plugins: [],
}

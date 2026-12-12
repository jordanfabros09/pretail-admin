/** Design tokens extracted from the Figma file "MIDTERM-TERMPROJECT". */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        brand: {
          DEFAULT: '#2463eb',
          dark: '#1746b3',
          soft: '#dbeafe',
          wash: '#eff6ff',
        },
        navy: '#101828',
        canvas: '#f4f7fb',
        ink: {
          DEFAULT: '#172033',
          2: '#334155',
          muted: '#64748b',
          faint: '#94a3b8',
        },
        line: { DEFAULT: '#e2e8f0', strong: '#cbd5e1' },
        surface: '#f8fafc',
        sidebar: { text: '#9aa9bf' },
        success: { DEFAULT: '#18845b', soft: '#e7f7ef' },
        warning: { DEFAULT: '#b76a13', soft: '#fff5df' },
        danger: { DEFAULT: '#c53d4d', soft: '#fdecee' },
        violet: { DEFAULT: '#7454c8', soft: '#f0ecff' },
        teal: { DEFAULT: '#087f8c' },
      },
      boxShadow: {
        card: '0 4px 16px 0 rgba(15, 23, 42, 0.05)',
        modal: '0 20px 50px -12px rgba(15, 23, 42, 0.25)',
        lift: '0 10px 28px -8px rgba(15, 23, 42, 0.14)',
      },
      borderRadius: { card: '12px' },
      fontSize: {
        '2xs': ['10px', { lineHeight: 'normal' }],
        xs2: ['11px', { lineHeight: 'normal' }],
        sm2: ['13px', { lineHeight: 'normal' }],
      },
    },
  },
  plugins: [],
}

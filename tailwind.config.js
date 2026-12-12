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
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          dark: 'rgb(var(--brand-dark) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          wash: 'rgb(var(--brand-wash) / <alpha-value>)',
        },
        navy: '#101828',
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        panel: 'rgb(var(--panel) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--ink) / <alpha-value>)',
          2: 'rgb(var(--ink-2) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
          faint: 'rgb(var(--ink-faint) / <alpha-value>)',
        },
        line: {
          DEFAULT: 'rgb(var(--line) / <alpha-value>)',
          strong: 'rgb(var(--line-strong) / <alpha-value>)',
        },
        surface: 'rgb(var(--surface) / <alpha-value>)',
        sidebar: { text: '#9aa9bf' },
        success: { DEFAULT: 'rgb(var(--success) / <alpha-value>)', soft: 'rgb(var(--success-soft) / <alpha-value>)' },
        warning: { DEFAULT: 'rgb(var(--warning) / <alpha-value>)', soft: 'rgb(var(--warning-soft) / <alpha-value>)' },
        danger: { DEFAULT: 'rgb(var(--danger) / <alpha-value>)', soft: 'rgb(var(--danger-soft) / <alpha-value>)' },
        violet: { DEFAULT: 'rgb(var(--violet) / <alpha-value>)', soft: 'rgb(var(--violet-soft) / <alpha-value>)' },
        teal: 'rgb(var(--teal) / <alpha-value>)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        modal: 'var(--shadow-modal)',
        lift: 'var(--shadow-lift)',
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

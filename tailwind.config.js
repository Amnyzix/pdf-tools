/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./public/index.html', './public/js/**/*.js'],
  theme: {
    extend: {
      colors: {
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover-rgb) / <alpha-value>)',
          fg: 'var(--accent-fg)'
        },
        carbon: {
          950: '#0c0c0e',
          900: '#141417',
          850: '#1a1a1f',
          800: '#222228',
          700: '#2b2b33',
          600: '#3c3c46',
          500: '#585864',
          400: '#9c9ca8',
          300: '#d4d4dc',
          200: '#e7e7ec',
          100: '#f5f5f7',
          50: '#fafafa'
        }
      },
      fontFamily: {
        display: [
          '"Newsreader"',
          'Georgia',
          'Cambria',
          '"Times New Roman"',
          'Times',
          'serif'
        ],
        sans: [
          '"DM Sans"',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif'
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace'
        ]
      }
    }
  },
  plugins: []
};

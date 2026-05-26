/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        felt: {
          dark: '#0d2b1c',
          mid:  '#1a5c35',
        },
        rail: '#6B3A2A',
      },
      borderRadius: {
        table: '60px',
      },
    },
  },
  plugins: [],
}

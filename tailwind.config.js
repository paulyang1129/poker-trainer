/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      screens: {
        xs: '480px',
      },
      colors: {
        // Page / app shell
        page: '#0a1510',

        // Felt — table surface ramp
        felt: {
          100: '#267042',
          200: '#1d6b40',
          300: '#1a5c35',
          400: '#165030',
          500: '#145230',
          600: '#0e3d25',
          700: '#0d3d24',
          800: '#0d2b1c',
        },

        // Rail — wooden border around the felt
        rail: {
          100: '#7a4520',
          200: '#6B3A2A',
          300: '#5a3018',
          400: '#3a1d0a',
        },

        // Chip token
        chip: {
          bright: '#ffe566',
          mid:    '#c89010',
          dark:   '#9a6e08',
        },

        // Card back
        'card-back': {
          edge:     '#1a3870',
          stripe_a: '#1e4494',
          stripe_b: '#142d6a',
        },
      },

      borderRadius: {
        'table-evaluator': '48px',
        'table-trainer':   '60px',
      },

      boxShadow: {
        felt: [
          '0 0 0 2px #3a1d0a',
          '0 24px 60px rgba(0,0,0,0.8)',
          'inset 0 1px 0 rgba(255,255,255,0.06)',
        ].join(', '),
        'felt-trainer': [
          '0 0 0 3px #3a1d0a',
          'inset 0 2px 0 rgba(255,255,255,0.07)',
          'inset 0 0 50px rgba(0,0,0,0.2)',
          '0 8px 40px rgba(0,0,0,0.7)',
        ].join(', '),
        'active-slot': '0 0 16px rgba(250,204,21,0.45)',
        cta:           '0 10px 15px -3px rgba(6,78,59,0.4)',
        popup:         '0 25px 50px -12px rgba(0,0,0,0.8)',
      },

      letterSpacing: {
        'x2':  '0.2em',
        'x25': '0.25em',
      },
    },
  },
  plugins: [],
}

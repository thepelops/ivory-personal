/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./personal.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: ['class', "[data-color-mode='dark']"],
  theme: {
    extend: {
      colors: {
        ivory: {
          50: '#FDFBF7',
          100: '#F8F5EE',
          200: '#F0EAE0',
          300: '#E4D9C8',
          400: '#D2C1AA',
          500: '#BCA488',
          600: '#9E8569',
          700: '#7B644D',
          800: '#4D3E30',
          900: '#2A2219',
          950: '#15110B',
        },
        mora: {
          700: '#18181e',
          800: '#15151a',
          850: '#111115',
          900: '#101014',
          950: '#09090b',
        },
        sage: {
          50: '#F5F7F4',
          100: '#E8ECE6',
          200: '#D2DDD0',
          500: '#647D68',
          700: '#3D5241',
          900: '#1E2B21',
        },
        accent: {
          amber: '#E59866',
          terracotta: '#D97757',
          teal: '#4E9A92',
          indigo: '#5C6BC0',
          rose: '#D47385',
        }
      },
      fontFamily: {
        sans: ['"DM Sans"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', '"Noto Sans"', 'sans-serif'],
        serif: ['Newsreader', 'Georgia', '"Times New Roman"', 'serif'],
        mono: ['"Ivory Iosevka"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      boxShadow: {
        '2xs': '0 1px 2px 0 rgba(0, 0, 0, 0.04)',
        'xs': '0 1px 3px 0 rgba(0, 0, 0, 0.08), 0 1px 2px -1px rgba(0, 0, 0, 0.08)',
        'soft': '0 2px 15px -3px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.02)',
        'elevated': '0 10px 30px -5px rgba(35, 25, 15, 0.08), 0 4px 10px -2px rgba(0, 0, 0, 0.04)',
        'dark-soft': '0 4px 20px -2px rgba(0, 0, 0, 0.4)',
        'inner-subtle': 'inset 0 1px 2px 0 rgba(0, 0, 0, 0.04)',
      },
      backdropBlur: {
        xs: '2px',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        scaleIn: {
          '0%': { opacity: '0', transform: 'scale(0.96)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        slideInRight: {
          '0%': { opacity: '0', transform: 'translateX(16px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-6px)' },
          '40%, 80%': { transform: 'translateX(6px)' },
        },
        pulseSubtle: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        floatSubtle: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-3px)' },
        }
      },
      animation: {
        fadeIn: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        scaleIn: 'scaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        slideInRight: 'slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        shake: 'shake 0.4s ease-in-out',
        pulseSubtle: 'pulseSubtle 2s infinite ease-in-out',
        floatSubtle: 'floatSubtle 3s ease-in-out infinite',
      }
    },
  },
  plugins: [],
}

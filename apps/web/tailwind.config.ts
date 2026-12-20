import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sanad: {
          50: '#eef7f4', 100: '#d7eDE5', 200: '#b0dccf', 300: '#7fc3b0',
          400: '#4aa691', 500: '#2b8a75', 600: '#1e6f5e', 700: '#195a4d',
          800: '#15493e', 900: '#103630', 950: '#082320'
        },
        gold: { 400: '#d9b64a', 500: '#c9a227', 600: '#a98516' },
        ink: { 50: '#f6f8f7', 100: '#eef1ef', 700: '#2b3a34', 800: '#1a2622', 900: '#0b1f2a' }
      },
      fontFamily: {
        sans: ['var(--font-app)'],
        display: ['var(--font-display)']
      },
      boxShadow: {
        card: '0 1px 3px rgba(11,31,42,0.08), 0 4px 16px rgba(11,31,42,0.06)'
      }
    }
  },
  plugins: []
};
export default config;

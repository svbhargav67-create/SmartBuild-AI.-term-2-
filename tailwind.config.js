/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#06080D',
          900: '#0B0F19',
          850: '#101624',
          800: '#161F33',
          700: '#212D47',
        },
        cyanPulse: {
          400: '#38BDF8',
          500: '#0EA5E9',
          600: '#0284C7',
        },
        emeraldGlow: {
          400: '#34D399',
          500: '#10B981',
        },
        amberWarm: {
          400: '#FBBF24',
          500: '#F59E0B',
        },
      },
      backgroundImage: {
        'radial-glow':
          'radial-gradient(600px circle at 50% 0%, rgba(56, 189, 248, 0.14), transparent 70%)',
        'grid-architectural':
          'linear-gradient(to right, rgba(148, 163, 184, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.06) 1px, transparent 1px)',
      },
      boxShadow: {
        'glass-sm': '0 4px 24px -4px rgba(2, 6, 23, 0.45)',
        'glass-lg': '0 24px 64px -16px rgba(2, 6, 23, 0.72)',
        'cyan-glow': '0 0 36px -6px rgba(56, 189, 248, 0.35)',
      },
    },
  },
  plugins: [],
};

import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef6f1", 100: "#d5e9dc", 200: "#a9d2b8", 300: "#77b48f", 400: "#4a9468",
          500: "#2d774c", 600: "#1f5f3b", 700: "#184b2f", 800: "#133b26", 900: "#0e2c1c",
        },
        tan: { 50: "#faf6ef", 100: "#f2e8d5", 300: "#d9bd8a", 500: "#b8915a", 700: "#8a6a3c" },
        ink: { 900: "#1c1f1d", 700: "#3a403c", 500: "#6b736e", 300: "#b6bcb8" },
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;

import type { Config } from "tailwindcss";
import typography from "@tailwindcss/typography";

export default {
  content: ["./app/**/*.{ts,tsx,mdx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#050706",
        panel: "#0b0f0d",
        line: "#202722",
        acid: "#c8ff3d",
        cyan: "#52e8e8",
        danger: "#ff5b5b",
        muted: "#89938c"
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "Arial", "sans-serif"],
        mono: ["var(--font-geist-mono)", "monospace"]
      },
      boxShadow: { glow: "0 0 40px rgba(200,255,61,.1)" }
    }
  },
  plugins: [typography]
} satisfies Config;

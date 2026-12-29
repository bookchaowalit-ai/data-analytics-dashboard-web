import { preload } from "react-dom";
import "./fonts.css";

// The font files are in public/fonts, their CSS in fonts.css. The classes set the --font-* variables.
// The font variables sit on <html>: the terminal tokens live on :root and read them from there.
// Barlow for words, Martian Mono for every figure, label and the ticker.
export const barlow = {
  variable: "ff-barlow",
  preload: [
    "/fonts/barlow-600-latin.488b5809.woff2",
    "/fonts/barlow-500-latin.80e7dc56.woff2",
    "/fonts/barlow-400-latin.7a686e76.woff2",
  ],
};

export const martian = {
  variable: "ff-martian",
  preload: ["/fonts/martian-mono-latin.29bf2691.woff2"],
};

/** Asks for the main files before the CSS is read. Call it in the layout with the fonts the page uses. */
export function preloadFonts(...fonts: { readonly preload: readonly string[] }[]) {
  for (const href of fonts.flatMap((font) => font.preload)) {
    preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
}

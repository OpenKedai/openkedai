import "../lib/jitless";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The brand font, imported here rather than in the CSS so its licence is in the build's notices.
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "../index.css";
import { useLocale } from "../lib/i18n";
import { GuestApp } from "./GuestApp";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

/** Draws the page again in a new language as soon as it is chosen. */
function App() {
  useLocale();
  return <GuestApp />;
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

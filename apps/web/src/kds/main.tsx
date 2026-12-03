import "../lib/jitless";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The brand font, imported here rather than in the CSS so its licence is in the build's notices.
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "../index.css";
import { useLocale } from "../lib/i18n";
import { KdsApp } from "./KdsApp";
import { applyTextSize, textSize } from "./ScreenMenu";
import { screen } from "./screen";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

/** Draws the screen again in a new language as soon as it is chosen. */
function App() {
  const locale = useLocale();
  return <KdsApp key={locale} />;
}

applyTextSize(textSize());
screen.start();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

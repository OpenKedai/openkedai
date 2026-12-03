import "./lib/jitless";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The brand font, imported here rather than in the CSS so its licence is in the build's notices.
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "./index.css";
import { useLocale } from "./lib/i18n";
import { makeRouter } from "./router";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});
const router = makeRouter(queryClient);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

/** Draws the pages again in a new language as soon as it is chosen, without reloading. */
function App() {
  const locale = useLocale();
  return <RouterProvider key={locale} router={router} />;
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

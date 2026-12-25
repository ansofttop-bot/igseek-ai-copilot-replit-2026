import { createRoot } from "react-dom/client";
import "./styles.css";
import "./styles/workspace.css";


// Only read appearance preferences. Never load the application/session or write to storage.
let ru = /^ru/i.test(navigator.language);
let dark = matchMedia("(prefers-color-scheme: dark)").matches;
try {
  const language = localStorage.getItem("igseek:lang"), theme = localStorage.getItem("igseek:theme");
  if (language) ru = language === "ru";
  if (theme === "dark" || theme === "light") dark = theme === "dark";
} catch { /* The example also works with storage disabled. */ }
document.documentElement.lang = ru ? "ru" : "en";
document.documentElement.classList.toggle("dark", dark);
document.documentElement.style.colorScheme = dark ? "dark" : "light";
if (ru) document.title = "Прыжок мяча · IGseek";
// Set the schema library's CSP mode before constructing any schemas. Loading these in
// order also avoids pulling any of the authenticated application's module initializers.
async function mount() {
  const { z } = await import("zod");
  z.config({ jitless: true });
  const { GuestAnimationDemo } = await import("./components/landing/GuestAnimationDemo");
  createRoot(document.getElementById("root")!).render(<GuestAnimationDemo ru={ru} />);
}
void mount();

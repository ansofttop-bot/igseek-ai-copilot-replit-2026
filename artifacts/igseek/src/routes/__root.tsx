import { Compass, RefreshCw } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { useT } from "../lib/i18n";
import { OfflineIndicator } from "../components/PWAInstallButton";
import { AutoAssistantBridge } from "../components/assistant/AutoAssistantBridge";

function NotFoundComponent() {
  const t = useT();
  return (
    <main className="ig-auth-screen">
      <section className="igseek-auth-card ig-recovery w-full max-w-md">
        <Compass aria-hidden="true" size={28} />
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t("Page not found")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("The page you're looking for doesn't exist or has been moved.")}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("Go home")}
          </Link>
        </div>
      </section>
    </main>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const t = useT();
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <main className="ig-auth-screen">
      <section role="alert" className="igseek-auth-card ig-recovery w-full max-w-md">
        <RefreshCw aria-hidden="true" size={28} />
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t("This page didn't load")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Something went wrong on our end. You can try refreshing or head back home.")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("Try again")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("Go home")}
          </a>
        </div>
      </section>
    </main>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "IGseek AI: chat, code and voice" },
      { name: "description", content: "Try a sample chat before signing in. Choose an AI agent, write code with Engine or talk with Wave in IGseek." },
      { property: "og:title", content: "IGseek AI: chat, code and voice" },
      { property: "og:description", content: "Explore IGseek with a sample chat. Switch agents, preview code in Engine and discover voice conversations with Wave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "IGseek AI: chat, code and voice" },
      { name: "twitter:description", content: "Explore IGseek with a sample chat. Switch agents, preview code in Engine and discover voice conversations with Wave." },
      { property: "og:image", content: "https://igseekai.vercel.app/pwa-512x512.png" },
      { name: "twitter:image", content: "https://igseekai.vercel.app/pwa-512x512.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&family=Instrument+Serif:ital@0;1&family=Urbanist:wght@600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: "https://db.onlinewebfonts.com/c/d08bafd725a4cfc309efb5a88e0b63a5?family=basis33",
      },
    ],
  }),
  component: RootComponent,
  pendingComponent: RootPendingComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent as any,
});

function RootPendingComponent() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background text-foreground">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
        <span className="text-xs text-muted-foreground uppercase tracking-widest">IGseek</span>
      </div>
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const path = useRouterState({ select: state => state.location.pathname });

  useEffect(() => {
    if (path === "/") return;
    // The deploy serves one SPA document. Its homepage canonical is not the workspace's URL.
    const home = Array.from(document.head.querySelectorAll("[data-igseek-home]"));
    home.forEach(node => node.remove());
    const robots = /^\/app\/?$/.test(path) ? document.createElement("meta") : null;
    if (robots) { robots.name = "robots"; robots.content = "noindex"; document.head.append(robots); }
    return () => { document.head.append(...home); robots?.remove(); };
  }, [path]);

  useEffect(() => {
    import("@/lib/theme").then(({ getStoredTheme, applyTheme }) => {
      applyTheme(getStoredTheme());
    });
    import("@/lib/i18n").then(({ readStoredLang, syncDocumentLang }) => {
      syncDocumentLang(readStoredLang());
    });
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <AutoAssistantBridge />
      <OfflineIndicator />
    </QueryClientProvider>
  );
}

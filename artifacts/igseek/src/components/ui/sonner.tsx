import { Toaster as Sonner } from "sonner";
import { useT } from "@/lib/i18n";

type ToasterProps = React.ComponentProps<typeof Sonner>;

export function Toaster(props: ToasterProps) {
  const t = useT();
  const top = "calc(var(--ig-view-top) + var(--ig-window-start))";
  return (
    <Sonner
      className="ig-notices"
      position="top-center"
      offset={{ top }}
      mobileOffset={{ top, left: 12, right: 12 }}
      dir="auto"
      visibleToasts={3}
      containerAriaLabel={t("Notifications")}
      closeButton
      toastOptions={{ closeButtonAriaLabel: t("Close") }}
      {...props}
    />
  );
}

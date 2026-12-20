import { AlertCircle, Loader2, Inbox, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
type Props = { icon?: LucideIcon; kind: "empty" | "error" | "loading"; title: string; description?: string; actionLabel?: string; onAction?: () => void };
export function WorkspaceState({icon: EmptyIcon = Inbox,kind,title,description,actionLabel,onAction}: Props) {
  const Icon = kind === "error" ? AlertCircle : kind === "loading" ? Loader2 : EmptyIcon;
  return <div className="ig-ux-state" role={kind === "error" ? "alert" : "status"} aria-busy={kind === "loading"}>
    <Icon size={24} className={kind === "loading" ? "animate-spin" : kind === "error" ? "text-destructive" : "text-muted-foreground"} aria-hidden="true"/>
    <strong className="text-sm">{title}</strong>
    {description && <p className="text-xs text-muted-foreground max-w-sm">{description}</p>}
    {actionLabel && onAction && <Button type="button" variant="outline" size="sm" onClick={onAction}>{actionLabel}</Button>}
  </div>;
}

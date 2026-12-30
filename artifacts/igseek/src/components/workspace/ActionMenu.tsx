import { Fragment, type ComponentProps, type KeyboardEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, EllipsisVertical, type LucideIcon } from "lucide-react";
import { useT } from "@/lib/i18n";

export type WorkspaceAction = {
  label: string;
  /** Stable policy key, never a translated label. */
  feature?: string;
  icon: LucideIcon;
  run: () => void;
  selected?: boolean;
  chip?: true | string;
  disabled?: boolean;
  spacePublish?: "chat";
  divider?: boolean;
  danger?: boolean;
};

// Both the @ picker and the action popovers contain native buttons. Tab still
// works normally, including when a tool is inserted asynchronously.
export function navigateActions(event: KeyboardEvent<HTMLElement>) {
  const { key } = event;
  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing ||
    !["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  const next = key === "Home" ? 0 : key === "End" ? items.length - 1
    : (at + (key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
  items[next].focus({ preventScroll: true });
  items[next].scrollIntoView({ block: "nearest", inline: "nearest" });
}

type ContentProps = Pick<ComponentProps<typeof Popover.Content>, "align" | "side" | "onCloseAutoFocus"> & {
  actions: WorkspaceAction[];
  label: string;
};

export function ActionMenuContent({ actions, label, align = "end", ...props }: ContentProps) {
  return (
    <Popover.Portal>
      <Popover.Content {...props} className="seek-menu" aria-label={label} align={align}
        sideOffset={8} collisionPadding={14} onKeyDown={navigateActions}>
        {actions.map(({ label, icon: Icon, run, disabled, selected, spacePublish, divider, danger }, i) => (
          <Fragment key={label}>
            {i > 0 && (divider || danger) && <hr className="seek-menu-divider" />}
            <Popover.Close type="button" disabled={disabled} onClick={run} aria-pressed={selected}
              data-space-publish={spacePublish} data-danger={danger || undefined}>
              <Icon aria-hidden="true" />
              <span>{label}</span>
              {selected && <Check aria-hidden="true" />}
            </Popover.Close>
          </Fragment>
        ))}
      </Popover.Content>
    </Popover.Portal>
  );
}

export function ActionMenu({ actions, label }: { actions: WorkspaceAction[]; label?: string }) {
  const t = useT();
  const name = label ?? t("More");
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={name}>
        <EllipsisVertical aria-hidden="true" />
      </Popover.Trigger>
      <ActionMenuContent actions={actions} label={name} />
    </Popover.Root>
  );
}

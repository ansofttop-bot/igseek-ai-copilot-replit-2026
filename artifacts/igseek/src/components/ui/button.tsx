import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "igseek-button ig-ui-button inline-flex items-center justify-center gap-2 whitespace-normal text-sm font-medium cursor-pointer disabled:pointer-events-none disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "ig-ui-button--primary",
        destructive: "ig-ui-button--danger",
        outline: "ig-ui-button--outline",
        secondary: "ig-ui-button--secondary",
        ghost: "ig-ui-button--ghost",
        // Retained API for existing callers; now rendered as a matte surface.
        glass: "ig-ui-button--outline",
        link: "ig-ui-button--link underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-9 px-4 py-2",
        sm: "min-h-8 rounded-lg px-3 py-1 text-xs",
        lg: "min-h-10 rounded-xl px-7 py-2 text-sm",
        icon: "ig-ui-button--icon h-9 w-9 rounded-xl",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };

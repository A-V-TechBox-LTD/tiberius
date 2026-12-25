import { cva } from "class-variance-authority";

// Plain module (no "use client") so server components can style links as buttons
export const buttonVariants = cva(
  "ui-button inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:pointer-events-none disabled:shadow-none",
  {
    variants: {
      variant: {
        default: "ui-btn-primary border border-highlight bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 disabled:border-border disabled:bg-muted disabled:text-muted-foreground",
        destructive: "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90 disabled:bg-muted disabled:text-muted-foreground",
        outline: "ui-btn-outline border border-edge bg-card shadow-xs hover:bg-accent hover:text-accent-foreground disabled:border-border disabled:bg-muted disabled:text-muted-foreground",
        secondary: "ui-btn-outline bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:text-muted-foreground",
        ghost: "hover:bg-accent hover:text-accent-foreground disabled:text-muted-foreground",
        link: "text-brand underline-offset-4 hover:underline",
      },
      size: {
        // Phone: 44 pt touch targets and the 17 pt semibold iOS button text
        default: "h-9 px-4 max-md:h-11 max-md:px-5 max-md:text-base max-md:font-semibold",
        sm: "h-8 px-3 max-md:h-9 max-md:px-4 max-md:font-semibold",
        lg: "h-10 px-6 max-md:h-12 max-md:text-base max-md:font-semibold",
        icon: "ui-btn-icon h-9 w-9 max-md:h-11 max-md:w-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

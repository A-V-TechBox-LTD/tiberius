import { pageTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

// Every page starts with the same header: title, one-line description (or none), actions on the right. Connectivity and Security keep the
// description under the title; a full-width page (oneLine) has it beside the title, except on a phone.
export function PageHeader({ title, description, actions, oneLine }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  oneLine?: boolean;
}) {
  if (oneLine) return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 max-sm:mb-6">
      <h1 className={cn(pageTitle, "min-w-0")}>{title}</h1>
      {description && <p className="min-w-0 text-sm text-muted-foreground max-sm:w-full">{description}</p>}
      {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto max-sm:mt-2">{actions}</div>}
    </div>
  );
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", description ? "mb-6" : "mb-4")}>
      <div className="min-w-0">
        <h1 className={pageTitle}>{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

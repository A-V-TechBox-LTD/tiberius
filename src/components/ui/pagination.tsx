"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PAGE_SIZES } from "@/lib/pagination";

// Bottom of a paged list: page size, previous, "Page X of Y", next — grouped on the right, one line on phones too
// Where it has little room (a narrow card, a small phone) only "X / Y"
// sizes: the list's own choice of page sizes (Devices); the server-paged lists use PAGE_SIZES
export function Pagination({ page, pages, pageSize, onPage, onPageSize, disabled, sizes = PAGE_SIZES }: {
  page: number;
  pages: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  disabled?: boolean;
  sizes?: readonly number[];
}) {
  return (
    <div className="@container/pager mt-4 w-full"><nav aria-label="Pagination" className="flex items-center justify-end gap-2 @max-[20.75rem]/pager:gap-1">
      <Select value={String(pageSize)} onValueChange={v => onPageSize(Number(v))}>
        <SelectTrigger aria-label="Entries per page" className="h-8 w-auto shrink-0 gap-2 @max-[20.75rem]/pager:gap-1 @max-[20.75rem]/pager:px-2"><SelectValue /></SelectTrigger>
        <SelectContent>
          {sizes.map(n => <SelectItem key={n} value={String(n)}>{n} per page</SelectItem>)}
        </SelectContent>
      </Select>
      <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Previous page" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="whitespace-nowrap text-sm text-muted-foreground @max-[20.75rem]/pager:hidden">Page {page} of {pages}</span>
      <span aria-label={`Page ${page} of ${pages}`} className="hidden whitespace-nowrap text-sm text-muted-foreground tabular-nums @max-[20.75rem]/pager:inline">{page} / {pages}</span>
      <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Next page" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav></div>
  );
}

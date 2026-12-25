// Page sizes for paged lists; the API validates against the same list
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 10;

export function pageSizeFrom(value: unknown): number {
  const n = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}

// Lists that are read whole in the browser (Devices, a network's clients): any size works
export const LIST_SIZES = [10, 15, 20, 25, 50, 100];
export const LIST_SIZE = 15;

// The sidebar, the AI chat and the page are the same floating panel (`ui-panel`, from md); the page scrolls inside its own (`ui-page`)
export const pagePanel = "ui-panel ui-page animate-fade-in min-w-0 flex-1";
export const pageWrapper = `${pagePanel} w-full px-4 pt-1 pb-6 md:px-8 md:py-6`;

// Audit, Connectivity and Security: a centred column
export const pageInner = "mx-auto w-full max-w-5xl";

// Every other page uses the whole width. Cards keep their size: a wider screen fits more of them in a row, it never stretches them
export const cardGrid = "grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]";
export const smallCardGrid = "grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]";

export const pageTitle = "ui-page-title text-xl font-semibold tracking-tight md:text-2xl";

// Compact layout: one card per section, rows separated by dividers
// A size container: its rows put the control beside the label only when the card is wide enough
export const rowList = "@container divide-y";
export const listBox = "ui-list divide-y overflow-hidden rounded-xl border border-edge bg-card shadow-xs";
// One of its groups as a card
export const rowCard = "ui-card min-w-0 overflow-hidden rounded-xl border border-edge bg-card shadow-xs";
export const listRow = "flex items-center justify-between gap-3 px-3 py-2.5";
export const rowControl = "w-full sm:w-72";
export const formFooter = "flex flex-col-reverse gap-2 pt-4 border-t sm:flex-row sm:justify-end";

// The title of a group inside a list, a menu or a dialog: a band across it, so that it can't be taken for a row. Solid in
// every theme, the glass ones too: rows scroll under it where it stays on top (sticky)
export const listTitle = "flex items-center gap-2 bg-[color-mix(in_oklab,var(--color-foreground)_14%,var(--color-background))] px-3 py-1.5 text-xs font-semibold";

// A menu that drops from a button (the account menu, Add User…)
export const menuContent = "z-50 rounded-lg border border-edge bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out";
export const menuItem = "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm cursor-pointer outline-none data-[highlighted]:bg-accent";

// The sidebar, the AI chat and the page are the same floating panel (`ui-panel`, from md); the page scrolls inside its own (`ui-page`)
export const pagePanel = "ui-panel ui-page animate-fade-in min-w-0 flex-1";
export const pageWrapper = `${pagePanel} w-full px-4 pt-1 pb-6 md:px-8 md:py-6`;

// Every page of Configuration: a centred column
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
// Tabs are part of the card they open: its first row, the open one marked on the row's dividing line. The row's right has
// the open tab's actions; where both don't fit beside each other, the actions get a row of their own under the tabs. So the
// line is drawn by both, not by the row. A phone shares the width between the tabs
export const tabBar = "flex flex-wrap";
export const tabList = "flex min-h-12 min-w-0 grow items-stretch gap-6 border-b px-5 max-md:w-full";
export const tabItem = "relative inline-flex items-center justify-center whitespace-nowrap text-sm font-medium text-muted-foreground outline-none transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.75 after:rounded-t-full hover:text-foreground focus-visible:rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/40 data-[state=active]:font-semibold data-[state=active]:text-brand data-[state=active]:after:bg-primary max-md:grow";
// What is only for a computer (max-md:hidden) leaves no empty row on a phone
export const tabActions = "flex min-h-12 grow flex-wrap items-center justify-end gap-2 border-b px-3 py-1.5 empty:hidden max-md:not-has-[>:not([class*='max-md:hidden'])]:hidden";

export const formFooter = "flex flex-col-reverse gap-2 pt-4 border-t sm:flex-row sm:justify-end";

// The title of a group inside a list, a menu or a dialog: a band across it, so that it can't be taken for a row. Solid in
// every theme, the glass ones too: rows scroll under it where it stays on top (sticky)
const titleBand = "flex items-center bg-[color-mix(in_oklab,var(--color-foreground)_14%,var(--color-background))] px-3 font-semibold";
export const listTitle = `${titleBand} gap-2 py-1.5 text-xs`;

// The groups of a Settings page: cards one under the other on a phone, from md columns of the page's own card (data-plain="md")
export const groupColumns = "flex flex-col gap-3 md:block md:columns-[16rem] md:gap-10 md:px-5 md:pt-3 md:pb-2 md:[column-rule:1px_solid_var(--color-border)] md:*:mb-3 md:*:break-inside-avoid";
export const groupTitle = `${titleBand} gap-3 py-2 text-sm md:bg-transparent md:px-0`;

// A menu that drops from a button (the account menu, Add User…)
export const menuContent = "z-50 rounded-lg border border-edge bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out";
export const menuItem = "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm cursor-pointer outline-none data-[highlighted]:bg-accent";

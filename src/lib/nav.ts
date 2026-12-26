import { Bell, Cable, ClipboardList, Clock, DatabaseBackup, Cpu, House, LayoutDashboard, Map, MonitorSmartphone, MapPin, Palette, PlugZap, Settings, ShieldCheck, SunMoon, Stamp, UsersRound, Workflow } from "lucide-react";

export interface NavItem { href: string; label: string; icon: React.ElementType; exact?: boolean; admin?: boolean }   // admin: only administrators see it, and its page lets in nobody else

// The first page: the house as it is now
export const HOME: NavItem = { href: "/", label: "Home", icon: LayoutDashboard, exact: true };

const shownTo = (admin: boolean) => (item: NavItem) => admin || !item.admin;

// The sections of the desktop sidebar, and of the Management tab's grouped list on a phone
export const sectionsFor = (admin: boolean) => SECTIONS.map(s => ({ ...s, items: s.items.filter(shownTo(admin)) }));
const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Management", items: [
      { href: "/devices", label: "Devices", icon: Cpu },
      { href: "/integrations", label: "Integrations", icon: PlugZap },
      { href: "/dashboards", label: "Dashboards", icon: MonitorSmartphone },
      { href: "/floorplans", label: "Floorplans", icon: Map },
    ],
  },
  {
    title: "Automations", items: [
      { href: "/flows", label: "Flows", icon: Workflow },
      { href: "/scenes", label: "Scenes", icon: Palette },
    ],
  },
  {
    title: "Location", items: [
      { href: "/areas", label: "Areas", icon: House },
      { href: "/zones", label: "Zones", icon: MapPin },
      { href: "/people", label: "People", icon: UsersRound },
    ],
  },
  {
    title: "Configuration", items: [
      { href: "/audit", label: "Audit", icon: ClipboardList, admin: true },
      { href: "/connectivity", label: "Connectivity", icon: Cable, admin: true },
      { href: "/security", label: "Security", icon: ShieldCheck, admin: true },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

// Configuration → Settings: a tab each, a page each on a phone. First one's own, then what is the same for everyone
export const settingsFor = (admin: boolean) => SETTINGS.filter(shownTo(admin));
const SETTINGS: NavItem[] = [
  { href: "/settings/visual", label: "Visual", icon: SunMoon },
  { href: "/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/settings/backup", label: "Backup", icon: DatabaseBackup },
  { href: "/settings/branding", label: "Branding", icon: Stamp, admin: true },
  { href: "/settings/timezone", label: "Timezone", icon: Clock, admin: true },
];

// Pages below a page (not a tab) on a phone: their back button goes one level up and shows that page's title
export const PAGE_TITLES: Record<string, string> = {
  "/devices": "Devices",
  "/integrations": "Integrations",
  "/dashboards": "Dashboards",
  "/floorplans": "Floorplans",
  "/flows": "Flows",
  "/scenes": "Scenes",
  "/areas": "Areas",
  "/zones": "Zones",
  "/people": "People",
  "/settings": "Settings",
  "/settings/timezone": "Timezone",
  "/connectivity": "Connectivity",
  "/connectivity/m365": "Microsoft 365",
};

// A person's and a group's page go back to the tab of Security they are listed in
export const PAGE_PARENTS: Record<string, { href: string; label: string }> = {
  "/security/users": { href: "/security", label: "Security" },
  "/security/groups": { href: "/security?tab=groups", label: "Security" },
};

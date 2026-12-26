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
      { href: "/management/devices", label: "Devices", icon: Cpu },
      { href: "/management/integrations", label: "Integrations", icon: PlugZap },
      { href: "/management/dashboards", label: "Dashboards", icon: MonitorSmartphone },
      { href: "/management/floorplans", label: "Floorplans", icon: Map },
    ],
  },
  {
    title: "Automations", items: [
      { href: "/automations/flows", label: "Flows", icon: Workflow },
      { href: "/automations/scenes", label: "Scenes", icon: Palette },
    ],
  },
  {
    title: "Location", items: [
      { href: "/location/areas", label: "Areas", icon: House },
      { href: "/location/zones", label: "Zones", icon: MapPin },
      { href: "/location/people", label: "People", icon: UsersRound },
    ],
  },
  {
    title: "Configuration", items: [
      { href: "/configuration/audit", label: "Audit", icon: ClipboardList, admin: true },
      { href: "/configuration/connectivity", label: "Connectivity", icon: Cable, admin: true },
      { href: "/configuration/security", label: "Security", icon: ShieldCheck, admin: true },
      { href: "/configuration/settings", label: "Settings", icon: Settings },
    ],
  },
];

// Configuration → Settings: a tab each, a page each on a phone. First one's own, then what is the same for everyone
export const settingsFor = (admin: boolean) => SETTINGS.filter(shownTo(admin));
const SETTINGS: NavItem[] = [
  { href: "/configuration/settings/visual", label: "Visual", icon: SunMoon },
  { href: "/configuration/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/configuration/settings/backup", label: "Backup", icon: DatabaseBackup },
  { href: "/configuration/settings/branding", label: "Branding", icon: Stamp, admin: true },
  { href: "/configuration/settings/timezone", label: "Timezone", icon: Clock, admin: true },
];

// The paths of the pages under the phone's Management tab
export const HOME_PREFIXES = ["/management/", "/automations/", "/location/", "/configuration/"];

// Pages below a page (not a tab) on a phone: their back button goes one level up and shows that page's title
export const PAGE_TITLES: Record<string, string> = {
  "/management/devices": "Devices",
  "/management/integrations": "Integrations",
  "/management/dashboards": "Dashboards",
  "/management/floorplans": "Floorplans",
  "/automations/flows": "Flows",
  "/automations/scenes": "Scenes",
  "/location/areas": "Areas",
  "/location/zones": "Zones",
  "/location/people": "People",
  "/configuration/settings": "Settings",
  "/configuration/settings/timezone": "Timezone",
  "/configuration/connectivity": "Connectivity",
  "/configuration/connectivity/m365": "Microsoft 365",
};

// A person's and a group's page go back to the tab of Security they are listed in
export const PAGE_PARENTS: Record<string, { href: string; label: string }> = {
  "/configuration/security/users": { href: "/configuration/security", label: "Security" },
  "/configuration/security/groups": { href: "/configuration/security?tab=groups", label: "Security" },
};

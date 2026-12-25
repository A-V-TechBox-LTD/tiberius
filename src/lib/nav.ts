import { Bell, Cable, ClipboardList, Clock, DatabaseBackup, Cpu, House, LayoutDashboard, MonitorSmartphone, MapPin, Palette, PlugZap, Settings, ShieldCheck, SunMoon, Type, UsersRound, Workflow } from "lucide-react";

export interface NavItem { href: string; label: string; icon: React.ElementType; exact?: boolean; admin?: boolean }   // admin: only administrators see it, and its page lets in nobody else

// The first page: the house as it is now
export const HOME: NavItem = { href: "/user", label: "Home", icon: LayoutDashboard, exact: true };

const shownTo = (admin: boolean) => (item: NavItem) => admin || !item.admin;

// The sections of the desktop sidebar, and of the Management tab's grouped list on a phone
export const sectionsFor = (admin: boolean) => SECTIONS.map(s => ({ ...s, items: s.items.filter(shownTo(admin)) }));
const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Management", items: [
      { href: "/user/management/devices", label: "Devices", icon: Cpu },
      { href: "/user/management/integrations", label: "Integrations", icon: PlugZap },
      { href: "/user/management/dashboards", label: "Dashboards", icon: MonitorSmartphone },
    ],
  },
  {
    title: "Automations", items: [
      { href: "/user/automations/flows", label: "Flows", icon: Workflow },
      { href: "/user/automations/scenes", label: "Scenes", icon: Palette },
    ],
  },
  {
    title: "Location", items: [
      { href: "/user/location/areas", label: "Areas", icon: House },
      { href: "/user/location/zones", label: "Zones", icon: MapPin },
      { href: "/user/location/people", label: "People", icon: UsersRound },
    ],
  },
  {
    title: "Configuration", items: [
      { href: "/user/configuration/audit", label: "Audit", icon: ClipboardList, admin: true },
      { href: "/user/configuration/connectivity", label: "Connectivity", icon: Cable, admin: true },
      { href: "/user/configuration/security", label: "Security", icon: ShieldCheck, admin: true },
      { href: "/user/configuration/settings", label: "Settings", icon: Settings },
    ],
  },
];

// Configuration → Settings: a tab each, a page each on a phone. First one's own, then what is the same for everyone
export const settingsFor = (admin: boolean) => SETTINGS.filter(shownTo(admin));
const SETTINGS: NavItem[] = [
  { href: "/user/configuration/settings/visual", label: "Visual", icon: SunMoon },
  { href: "/user/configuration/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/user/configuration/settings/backup", label: "Backup", icon: DatabaseBackup },
  { href: "/user/configuration/settings/name", label: "Name", icon: Type, admin: true },
  { href: "/user/configuration/settings/timezone", label: "Timezone", icon: Clock, admin: true },
];

// The paths of the pages under the phone's Management tab
export const HOME_PREFIXES = ["/user/management/", "/user/automations/", "/user/location/", "/user/configuration/"];

// Pages below a page (not a tab) on a phone: their back button goes one level up and shows that page's title
export const PAGE_TITLES: Record<string, string> = {
  "/user/management/devices": "Devices",
  "/user/management/integrations": "Integrations",
  "/user/management/dashboards": "Dashboards",
  "/user/automations/flows": "Flows",
  "/user/automations/scenes": "Scenes",
  "/user/location/areas": "Areas",
  "/user/location/zones": "Zones",
  "/user/location/people": "People",
  "/user/configuration/settings": "Settings",
  "/user/configuration/settings/timezone": "Timezone",
  "/user/configuration/connectivity": "Connectivity",
  "/user/configuration/connectivity/m365": "Microsoft 365",
};

// A person's and a group's page go back to the tab of Security they are listed in
export const PAGE_PARENTS: Record<string, { href: string; label: string }> = {
  "/user/configuration/security/users": { href: "/user/configuration/security", label: "Security" },
  "/user/configuration/security/groups": { href: "/user/configuration/security?tab=groups", label: "Security" },
};

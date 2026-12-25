import { Bell, ClipboardList, DatabaseBackup, Cpu, House, LayoutDashboard, MonitorSmartphone, MapPin, Palette, PlugZap, Settings, ShieldCheck, SlidersHorizontal, SunMoon, UsersRound, Workflow } from "lucide-react";

export interface NavItem { href: string; label: string; icon: React.ElementType; exact?: boolean }

// System pages (admin area), A to Z: the desktop sidebar's System section and the System tab's list on a phone
export const SYSTEM_ITEMS: NavItem[] = [
  { href: "/admin/audit", label: "Audit", icon: ClipboardList },
  { href: "/admin/connectivity", label: "Connectivity", icon: PlugZap },
  { href: "/admin/security", label: "Security", icon: ShieldCheck },
  { href: "/admin/settings", label: "Settings", icon: SlidersHorizontal },
];

// The User Area's first page: the house as it is now
export const HOME: NavItem = { href: "/user", label: "Home", icon: LayoutDashboard, exact: true };

// The User Area's sections: the desktop sidebar's Management, Automations, Location and Configuration, and the Management tab's
// grouped list on a phone
export const HOME_SECTIONS: { title: string; items: NavItem[] }[] = [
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
  { title: "Configuration", items: [{ href: "/user/configuration/settings", label: "Settings", icon: Settings }] },
];

// Configuration → Settings: a tab each, a page each on a phone
export const SETTINGS_TABS: NavItem[] = [
  { href: "/user/configuration/settings/visual", label: "Visual", icon: SunMoon },
  { href: "/user/configuration/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/user/configuration/settings/backup", label: "Backup", icon: DatabaseBackup },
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
  "/admin/settings": "Settings",
  "/admin/settings/timezone": "Timezone",
  "/admin/settings/notifications": "Notifications",
  "/admin/connectivity": "Connectivity",
  "/admin/connectivity/m365": "Microsoft 365",
};

// A person's and a group's page go back to the tab of Security they are listed in
export const PAGE_PARENTS: Record<string, { href: string; label: string }> = {
  "/admin/security/users": { href: "/admin/security", label: "Security" },
  "/admin/security/groups": { href: "/admin/security?tab=groups", label: "Security" },
};

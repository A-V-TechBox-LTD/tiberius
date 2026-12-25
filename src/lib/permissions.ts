// What the people of a group are. Fixed: a group picks from these. An administrator also has Audit, Connectivity, Security,
// and in Settings the name, the colours and the timezone
export const TIBERIUS_PERMISSIONS = [
  { key: "administrator", label: "Administrator" },
  { key: "user", label: "User" },
] as const;

export type WebappPermissionKey = typeof TIBERIUS_PERMISSIONS[number]["key"];
export const PERMISSION_KEYS = TIBERIUS_PERMISSIONS.map(p => p.key) as [WebappPermissionKey, ...WebappPermissionKey[]];

export const DEFAULT_GROUPS: { name: string; permissions: WebappPermissionKey[] }[] = [
  { name: "Administrators", permissions: ["administrator"] },
  { name: "Users", permissions: ["user"] },
];

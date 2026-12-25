// What a group can open. Fixed: a group picks from these
export const TIBERIUS_PERMISSIONS = [
  { key: "administrator", label: "Admin area" },
  { key: "user", label: "User area" },
] as const;

export type WebappPermissionKey = typeof TIBERIUS_PERMISSIONS[number]["key"];
export const PERMISSION_KEYS = TIBERIUS_PERMISSIONS.map(p => p.key) as [WebappPermissionKey, ...WebappPermissionKey[]];

export const DEFAULT_GROUPS: { name: string; permissions: WebappPermissionKey[] }[] = [
  { name: "Administrators", permissions: ["administrator"] },
  { name: "Users", permissions: ["user"] },
];

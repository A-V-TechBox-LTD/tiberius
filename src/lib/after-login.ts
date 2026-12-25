// Where a login leads: the User Area, or the dashboard whose address asked for it (only ever its number, never an address)
export const afterLogin = (dashboard: unknown) => typeof dashboard === "string" && /^[1-9]\d{0,5}$/.test(dashboard) ? `/kiosk/${dashboard}` : "/user";

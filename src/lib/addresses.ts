// Addresses in number order (192.0.2.9 before 192.0.2.10); anything else after them
export const addressSort = (a: string) => /^\d+(\.\d+){3}$/.test(a) ? a.split(".").map(n => n.padStart(3, "0")).join(".") : `~${a}`;

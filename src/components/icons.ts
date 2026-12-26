import { createLucideIcon } from "lucide-react";

// Icons Lucide doesn't have, drawn its way (24 by 24, lines of 2)
// A British wall socket: the earth above, live and neutral below
export const SocketUk = createLucideIcon("SocketUk", [
  ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "4", key: "a" }], ["path", { d: "M12 7v4", key: "b" }], ["path", { d: "M7 15.5h3", key: "c" }], ["path", { d: "M14 15.5h3", key: "d" }],
]);
export const SocketEu = createLucideIcon("SocketEu", [
  ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "4", key: "a" }], ["circle", { cx: "12", cy: "12", r: "5.5", key: "b" }], ["path", { d: "M10 12h.01", key: "c" }], ["path", { d: "M14 12h.01", key: "d" }],
]);
// Lucide's Blinds, drawn up
export const BlindsOpen = createLucideIcon("BlindsOpen", [
  ["path", { d: "M3 3h18", key: "a" }], ["path", { d: "M20 7H8", key: "b" }], ["path", { d: "M4 3v14", key: "c" }], ["circle", { cx: "4", cy: "19", r: "2", key: "d" }],
]);

// A villa for the pictures, invented, as the AI describes a home (src/lib/floorplan/home.ts): an evening or a day with a pool.
// [type, x, y, along x, along y, face, colour]
const o = (type, x, y, width) => ({ type, at: [x, y], width }), w = (a, b, c, d, outer = false) => ({ from: [a, b], to: [c, d], outer });
const r = (name, floor, a, b, c, d) => ({ name, floor, polygon: [[a, b], [c, b], [c, d], [a, d]] });
const things = [
  // Bedroom
  ["rug", 2.3, 1.7, 3, 2, "down", "#cbbfae"], ["bed", 2.3, 1.2, 1.8, 2.1, "down", "#3f5f73"], ["nightstand", 1.12, .4, .5, .45, "down"], ["nightstand", 3.48, .4, .5, .45, "down"], ["wardrobe", 1.9, 3.42, 2.8, .6, "up"], ["armchair", 4.38, .75, .85, .85, "down", "#b9704a"], ["plant", .45, .5, .5, .5, "down"],
  // Its bathroom
  ["bath", 6.3, .65, 1.75, .8, "down"], ["shower", 5.62, 1.85, .95, .95, "down"], ["sink", 7.28, 1.95, .48, 1.2, "left"], ["toilet", 7.18, 3.1, .68, .38, "left"],
  // Office
  ["rug", 9.2, 2.1, 1.9, 1.6, "down", "#8fa39a"], ["desk", 9.1, .6, 1.7, .75, "down"], ["office_chair", 9.1, 1.4, .6, .6, "up"], ["bookshelf", 10.35, 1.9, .35, 2.2, "left"], ["armchair", 8.15, 2, .85, .85, "right", "#c9a24a"], ["plant", 10.2, 3.4, .5, .5, "down"],
  // Children's room
  ["rug", 11.8, 2.2, 1.6, 1.6, "down", "#7fb0b5"], ["bed", 13, 1.2, 1, 2, "down", "#d9795d"], ["nightstand", 12.22, .4, .45, .45, "down"], ["desk", 11.35, .5, 1.1, .6, "down"], ["office_chair", 11.35, 1.15, .5, .5, "up"], ["wardrobe", 13.22, 3, .6, 1.3, "left"],
  // Second bathroom
  ["shower", 15.4, .65, .95, .95, "down"], ["toilet", 14.35, .5, .38, .68, "down"], ["sink", 13.93, 1.85, .48, .9, "right"], ["washer", 15.55, 2.1, .6, .6, "left"], ["washer", 15.55, 2.75, .6, .6, "left"], ["plant", 15.6, 3.4, .45, .45, "down"],
  // Living room
  ["rug", 6.4, 6.1, 3.4, 3.1, "left", "#d8cdbb"], ["tv", 4.13, 6.1, .42, 2.2, "right"], ["sofa", 8, 6.1, 1, 2.9, "left", "#3e6b5c"], ["coffee_table", 6.45, 6.1, .75, 1.3, "left"], ["armchair", 5.75, 7.6, .85, .85, "up", "#c98a4b"], ["armchair", 6.95, 7.6, .85, .85, "up", "#c98a4b"], ["bookshelf", 6.3, 4.06, 2, .35, "down"], ["plant", 7.5, 4.15, .55, .55, "down"], ["plant", 8.95, 8.2, .6, .6, "down"], ["piano", 9.7, 4.2, 1.5, .65, "down"],
  // Dining
  ["rug", 10.75, 6.5, 2.3, 2.9, "left", "#a9b3b8"], ["table", 10.75, 6.5, 1, 2.3, "left", "#8a5f3e"], ...[5.75, 6.5, 7.25].flatMap(y => [["chair", 10, y, .48, .48, "right", "#37424f"], ["chair", 11.5, y, .48, .48, "left", "#37424f"]]),
  // Kitchen
  ["fridge", 15.52, 4.3, .7, .75, "left"], ["counter", 15.57, 5, .62, .65, "left", "#2f4b45"], ["hob", 15.57, 5.73, .62, .8, "left", "#2f4b45"], ["counter", 15.57, 6.43, .62, .6, "left", "#2f4b45"], ["kitchen_sink", 15.57, 7.13, .62, .8, "left", "#2f4b45"], ["counter", 15.57, 7.93, .62, .8, "left", "#2f4b45"],
  ["island", 13.75, 6.2, .95, 2.5, "right", "#a9835c"], ...[5.4, 6.2, 7].map(y => ["stool", 13, y, .4, .4, "right", "#e9e2d4"]),
  // Garage and drive
  ["car", 1.9, 6.05, 1.75, 3.9, "down", "#3a4654"], ["hedge", .3, 11, .5, 4.7, "right"], ["plant", 3.5, 9.1, .55, .55, "down"], ["plant", 3.5, 10.7, .55, .55, "down"], ["plant", 3.5, 12.3, .55, .55, "down"],
  // Terrace and pool
  ["plant", 5.75, 8.98, .55, .55, "down"], ["plant", 9.05, 8.98, .55, .55, "down"], ["plant", 13, 8.98, .55, .55, "down"],
  ["pool", 11.6, 11.45, 5.6, 2.7, "down"], ["rug", 6.9, 11.4, 2.6, 2.6, "right", "#b8b0a2"], ["sofa", 6.15, 11.4, .95, 2.3, "right", "#e6dfd2"], ["coffee_table", 7.35, 11.4, .65, 1.1, "right"],
  ["grill", 14.9, 9.1, 1.2, .6, "down"], ["sunbed", 15.6, 10.8, 1.95, .75, "left", "#f0eadc"], ["sunbed", 15.6, 12.3, 1.95, .75, "left", "#f0eadc"], ["parasol", 16.2, 11.55, 1.9, 1.9, "down", "#d9795d"],
  // Garden
  ["hedge", 18.2, .3, 3.5, .5, "down"], ["hedge", 19.72, 6.5, .5, 12.7, "left"], ["tree", 18.2, 1.9, 1.8, 1.8, "down"], ["tree", 17.2, 4.4, 1.4, 1.4, "down"], ["round_table", 18, 7.6, 1.1, 1.1, "down"], ["chair", 17.15, 7.6, .48, .48, "right", "#37424f"], ["chair", 18.85, 7.6, .48, .48, "left", "#37424f"], ["chair", 18, 6.75, .48, .48, "down", "#37424f"], ["tree", 18.4, 11.6, 1.6, 1.6, "down"],
];
export const VILLA = light => ({ light,
  walls: [w(0, 0, 16, 0, true), w(16, 0, 16, 8.6, true), w(16, 8.6, 0, 8.6, true), w(0, 8.6, 0, 0, true), w(0, 3.8, 16, 3.8), w(3.8, 3.8, 3.8, 8.6), w(5, 0, 5, 3.8), w(7.6, 0, 7.6, 3.8), w(10.6, 0, 10.6, 3.8), w(13.6, 0, 13.6, 3.8)],
  openings: [o("window", 0, 1.9, 1.6), o("window", 6.3, 0, 1), o("window", 9.1, 0, 1.6), o("window", 11.5, 0, 1.2), o("window", 14.6, 0, .8), o("window", 16, 7.1, 1.7), o("window", 16, 5.2, 1.2),
    o("door", 4.4, 3.8, .85), o("door", 5, 2.9, .8), o("door", 8.2, 3.8, .85), o("door", 11.2, 3.8, .85), o("door", 14.4, 3.8, .85), o("door", 4.6, 8.6, .95), o("garage_door", 1.9, 8.6, 2.8), o("sliding_door", 7.35, 8.6, 2.7), o("sliding_door", 11, 8.6, 3)],
  rooms: [r("Bedroom", "light_wood", 0, 0, 5, 3.8), r("Bathroom", "dark_tile", 5, 0, 7.6, 3.8), r("Office", "wood", 7.6, 0, 10.6, 3.8), r("Children", "light_wood", 10.6, 0, 13.6, 3.8), r("Shower", "marble", 13.6, 0, 16, 3.8),
    r("Garage", "concrete", 0, 3.8, 3.8, 8.6), r("Living room", "wood", 3.8, 3.8, 12.3, 8.6), r("Kitchen", "marble", 12.3, 3.8, 16, 8.6), r("Drive", "gravel", 0, 8.6, 3.8, 13.4), r("Entrance", "stone", 3.8, 8.6, 5.3, 13.4), r("Terrace", "decking", 5.3, 8.6, 16.9, 13.4),
    { name: "Garden", floor: "grass", polygon: [[16, 0], [20, 0], [20, 13.4], [16.9, 13.4], [16.9, 8.6], [16, 8.6]] }],
  furniture: things.map(([type, x, y, a, b, face, color]) => ({ type, at: [x, y], size: [a, b], face, ...(color ? { color } : {}) })) });
// What stands on it: [id, name, kind, x, y, on or its state], x and y in percent of its picture
export const ON_VILLA = [
  ["l1", "Living Room Light", "light", 34.9, 38.1, true], ["l2", "Dining Light", "light", 53.2, 43.6, true], ["l3", "Kitchen Light", "light", 62.6, 35.6, true],
  ["l4", "Bedroom Light", "light", 23.6, 24.6, true], ["l5", "Bathroom Light", "light", 35.4, 23.7, true], ["l6", "Office Light", "light", 46.9, 23.7, true],
  ["l7", "Children's Light", "light", 57.9, 25.5, false], ["l8", "Terrace Lights", "light", 37.8, 67.6, true], ["l9", "Pool Lights", "light", 71, 80.2, true],
  ["l10", "Garden Lights", "light", 83.7, 42.3, true], ["b1", "Terrace Blinds", "cover", 38.6, 59.9, "Open"], ["b2", "Bedroom Blinds", "cover", 9.8, 19.7, "Closed"],
  ["g1", "Garage Door", "cover", 15.1, 60.5, "Closed"], ["p1", "TV", "plug", 25.7, 49.8, true], ["p2", "Car Charger", "plug", 22, 34.4, true],
  ["p3", "Washing Machine", "plug", 72.2, 22.9, false], ["c1", "Garden Camera", "camera", 77.7, 63.1, null], ["v1", "Vacuum", "vacuum", 46.6, 54.2, "Charging"],
  ["s1", "Living Room Sensor", "sensor", 44.2, 34.4, "21.6 °C"], ["s2", "Pool Sensor", "sensor", 56.2, 78.9, "27.4 °C"], ["m1", "Kitchen Speaker", "media", 65.8, 51, null],
];

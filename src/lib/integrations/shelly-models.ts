// Shelly's product codes and the names on the box, from aioshelly (Home Assistant's Shelly library, aioshelly/const.py, 2026-12-21).
// A code that isn't here is shown as it is.
const NAMES: Record<string, string> = {
  "SHSW-1": "Shelly 1", "SHSW-L": "Shelly 1L", "SHSW-PM": "Shelly 1PM", "SHSW-21": "Shelly 2", "SHSW-25": "Shelly 2.5", "SH2LED-1": "Shelly 2LED", "SHSW-44": "Shelly 4Pro",
  "SHAIR-1": "Shelly Air", "SHBLB-1": "Shelly Bulb", "SHCB-1": "Shelly Bulb RGBW", "SHBTN-1": "Shelly Button1", "SHBTN-2": "Shelly Button1", "SHCL-255": "Shelly Color",
  "SHDM-1": "Shelly Dimmer", "SHDM-2": "Shelly Dimmer 2", "SHDIMW-1": "Shelly Dimmer W1", "SHBDUO-1": "Shelly DUO", "SHDW-1": "Shelly Door/Window", "SHDW-2": "Shelly Door/Window 2",
  "SHEM": "Shelly EM", "SHEM-3": "Shelly 3EM", "SHWT-1": "Shelly Flood", "SHGS-1": "Shelly Gas", "SHHT-1": "Shelly H&T", "SHIX3-1": "Shelly i3", "SHMOS-01": "Shelly Motion",
  "SHMOS-02": "Shelly Motion 2", "SHPLG-1": "Shelly Plug", "SHPLG2-1": "Shelly Plug E", "SHPLG-S": "Shelly Plug S", "SHPLG-U1": "Shelly Plug US", "SHRGBWW-01": "Shelly RGBW",
  "SHRGBW2": "Shelly RGBW2", "SHSEN-1": "Shelly Sense", "SHSM-01": "Shelly Smoke", "SHSM-02": "Shelly Smoke 2", "SHSPOT-1": "Shelly Spot", "SHSPOT-2": "Shelly Spot 2",
  "SHUNI-1": "Shelly UNI", "SHTRV-01": "Shelly Valve", "SHBVIN-1": "Shelly Vintage", "SHVIN-1": "Shelly Vintage", "SNGW-BT01": "Shelly BLU Gateway", "S3GW-1DBT001": "Shelly BLU Gateway Gen3",
  "S1CM-0DXW00": "Shelly Camera", "S1CM-0DXW10": "Shelly Window Camera", "SNSW-001X16EU": "Shelly Plus 1", "SNSW-001X8EU": "Shelly Plus 1 Mini", "SNSW-001X15UL": "Shelly Plus 1 UL",
  "SNGW-0A11WW010": "Shelly Plus 10V", "SNDM-00100WW": "Shelly Plus 0-10V Dimmer", "SNSW-001P16EU": "Shelly Plus 1PM", "SNSW-001P8EU": "Shelly Plus 1PM Mini",
  "SNSW-001P15UL": "Shelly Plus 1PM UL", "SNSW-002P16EU": "Shelly Plus 2PM", "SNSW-002P15UL": "Shelly Plus 2PM UL", "SNSW-102P16EU": "Shelly Plus 2PM", "SNSN-0013A": "Shelly Plus H&T",
  "SNSN-0024X": "Shelly Plus I4", "SNSN-0D24X": "Shelly Plus I4DC", "SNPL-00110IT": "Shelly Plus Plug IT", "SNPL-00112EU": "Shelly Plus Plug S", "SNPL-10112EU": "Shelly Plus Plug S",
  "SNPL-00112UK": "Shelly Plus Plug UK", "SNPL-00116US": "Shelly Plus Plug US", "SNPM-001PCEU16": "Shelly Plus PM Mini", "SNDC-0D4P10WW": "Shelly Plus RGBW PM",
  "SNSN-0031Z": "Shelly Plus Smoke", "SNSN-0043X": "Shelly Plus Uni", "SNDM-0013US": "Shelly Plus Wall Dimmer", "SPSW-001XE16EU": "Shelly Pro 1", "SPSW-101XE16EU": "Shelly Pro 1",
  "SPSW-201XE16EU": "Shelly Pro 1", "SPSW-201XE15UL": "Shelly Pro 1 UL", "SPCB-01VENEU": "Shelly Pro 1CB", "SPCB-02VENEU": "Shelly Pro 2CB", "SPCB-03VENEU": "Shelly Pro 3CB",
  "SPCB-04VENEU": "Shelly Pro 4CB", "SPSW-001PE16EU": "Shelly Pro 1PM", "SPSW-101PE16EU": "Shelly Pro 1PM", "SPSW-201PE16EU": "Shelly Pro 1PM", "SPSW-201PE15UL": "Shelly Pro 1PM UL",
  "SPSW-002XE16EU": "Shelly Pro 2", "SPSW-102XE16EU": "Shelly Pro 2", "SPSW-202XE16EU": "Shelly Pro 2", "SPSW-202XE12UL": "Shelly Pro 2 UL", "SPSW-002PE16EU": "Shelly Pro 2PM",
  "SPSW-102PE16EU": "Shelly Pro 2PM", "SPSW-202PE16EU": "Shelly Pro 2PM", "SPSW-003XE16EU": "Shelly Pro 3", "SPSW-004PE16EU": "Shelly Pro 4PM", "SPSW-104PE16EU": "Shelly Pro 4PM",
  "SPSW-204PE16EU": "Shelly Pro 4PM", "SPDM-001PE01EU": "Shelly Pro Dimmer 1PM", "SPDM-002PE01EU": "Shelly Pro Dimmer 2PM", "SPCC-001PE10EU": "Shelly Pro Dimmer 0/1-10V PM",
  "SPSH-002PE16EU": "Shelly Pro Dual Cover PM", "SPEM-002CEBEU50": "Shelly Pro EM", "SPEM-003CEBEU": "Shelly Pro 3EM", "SPEM-003CEBEU120": "Shelly Pro 3EM",
  "SPEM-003CEBEU400": "Shelly Pro 3EM-400", "SPEM-003CEBEU63": "Shelly Pro 3EM 3CT63", "SPDC-0D5PE16EU": "Shelly Pro RGBWW PM", "SAWD-0A1XX10EU1": "Shelly Wall Display",
  "SAWD-6A1XX10EU0": "Shelly Wall Display X1i", "SAWD-2A1XX10EU1": "Shelly Wall Display X2", "SAWD-5A1XX10EU0": "Shelly Wall Display X2i", "SAWD-3A1XE10EU2": "Shelly Wall Display XL",
  "S3SW-001X16EU": "Shelly 1 Gen3", "S3SW-0A1X1EUL": "Shelly 1L Gen3", "S3SW-001X8EU": "Shelly 1 Mini Gen3", "S3SW-001P16EU": "Shelly 1PM Gen3", "S3SW-001P8EU": "Shelly 1PM Mini Gen3",
  "S3SW-0A2X4EUL": "Shelly 2L Gen3", "S3SW-002P16EU": "Shelly 2PM Gen3", "S3EM-003CXCEU63": "Shelly 3EM-63 Gen3", "S3SN-1U12A": "Shelly AZ H&T", "S3PL-10112EU": "Shelly AZ Plug",
  "S3DM-0A1WW": "Shelly DALI Dimmer Gen3", "S3DM-0010WW": "Shelly Dimmer 0/1-10V PM Gen3", "S4DM-0010WW": "Shelly Dimmer 0/1-10V PM Gen4", "S3DM-0A101WWL": "Shelly Dimmer Gen3",
  "S3BL-D010009AEU": "Shelly Duo Bulb Gen3", "S3EM-002CXCEU": "Shelly EM Gen3", "S4EM-002CXCEU": "Shelly EM Gen4", "S3SN-0U12A": "Shelly H&T Gen3", "S3SN-0024X": "Shelly I4 Gen3",
  "S3BL-C010007AEU": "Shelly Multicolor Bulb Gen3", "S3PL-20112EU": "Shelly Outdoor Plug S Gen3", "S3SN-0U53X": "Shelly Pill", "S3PM-001PCEU16": "Shelly PM Mini Gen3",
  "S3PL-30110EU": "Shelly Plug M Gen3", "S3PL-00112EU": "Shelly Plug S Gen3", "S3PL-30116EU": "Shelly Plug PM Gen3", "S3SH-0A2P4EU": "Shelly Shutter", "S3XT-0S": "Shelly X",
  "S3MX-0A": "Shelly X", "S4SW-001X16EU": "Shelly 1 Gen4", "S4SW-0A1X1EUL": "Shelly 1L Gen4", "S4SW-001X8EU": "Shelly 1 Mini Gen4", "S4SW-001P16EU": "Shelly 1PM Gen4",
  "S4SW-001P8EU": "Shelly 1PM Mini Gen4", "S4SW-002X16EU": "Shelly 2 Gen4", "S4SW-0A2X4EUL": "Shelly 2L Gen4", "S4SW-002P16EU": "Shelly 2PM Gen4", "S4PB-00CU000002": "Shelly Cury",
  "S4DM-0A101WWL": "Shelly Dimmer Gen4", "S4DM-0A102US": "Shelly Dimmer Gen4 US", "S4EM-001PXCEU16": "Shelly EM Mini Gen4", "S4EM-001CXCEU63": "Shelly EM-63 Gen4",
  "S4SN-0A24X": "Shelly I4 Gen4", "S4SN-0071A": "Shelly Flood Gen4", "S4SN-0071Z": "Shelly Flood S Gen4", "S4NL-0A11EUB": "Shelly Nolu Bars Gen4", "S4NL-0A12EUF": "Shelly Nolu Floor Gen4",
  "S4NL-0A11EUH": "Shelly Nolu Hexo Gen4", "S4NL-0A11EUM": "Shelly Nolu Mosaic Gen4", "S4NL-0A11EUT": "Shelly Nolu Trigon Gen4", "S4PL-00116US": "Shelly Plug US Gen4",
  "S4PL-00416EU": "Shelly Power Strip 4 Gen4", "S4PL-10416EU": "Shelly Power Strip 4 Gen4", "S4PL-00415US": "Shelly Power Strip 4 US Gen4", "S4SN-0U61X": "Shelly Presence Gen4",
  "S4CC-0D1XX1WW1": "Shelly IR Controller Gen4",
  // Bluetooth (shelly-api-docs.shelly.cloud/docs-ble, openHAB's ShellyDevices.java)
  "SBBT-002C": "Shelly BLU Button1", "SBBT-102C": "Shelly BLU Button Tough ZB", "SBBT-004CEU": "Shelly BLU Wall Switch 4", "SBBT-004CUS": "Shelly BLU RC Button 4", "SBBT-104CUS": "Shelly BLU RC Button 4 ZB",
  "SBDW-002C": "Shelly BLU Door/Window", "SBDW-103C": "Shelly BLU Door/Window ZB", "SBHT-003C": "Shelly BLU H&T", "SBHT-103C": "Shelly BLU H&T Display ZB", "SBHT-203C": "Shelly BLU H&T ZB",
  "SBMO-003Z": "Shelly BLU Motion", "SBMO-103Z": "Shelly BLU Motion ZB", "SBDI-003E": "Shelly BLU Distance", "SBRC-005B": "Shelly BLU Remote", "SBTR-001AEU": "Shelly BLU TRV", "SBWS-90CM": "Shelly BLU Weather Station",
};

// The BLU devices speak only Bluetooth: a Shelly near them passes on what they say. The cloud lists them as generation
// "GBLE", with product codes that start with SB
export const isBluetooth = (d: { gen?: string; code?: string }) => d.gen === "GBLE" || /^SB[A-Z]{2}-/.test(d.code ?? "");

export const shellyModel = (code?: string) => code && (NAMES[code] ?? code);

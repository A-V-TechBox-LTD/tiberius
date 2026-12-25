import { getSetting } from "./encryption";
import { DATE_FORMATS, TIME_FORMATS, DEFAULT_DATETIME, type DateTimePrefs, type DateFormat, type TimeFormat } from "./datetime";

export async function getDateTimePrefs(): Promise<DateTimePrefs> {
  const [timezone, dateFormat, timeFormat] = await Promise.all([
    getSetting("webapp_timezone"),
    getSetting("webapp_dateFormat"),
    getSetting("webapp_timeFormat"),
  ]);
  return {
    timezone: timezone || DEFAULT_DATETIME.timezone,
    dateFormat: (DATE_FORMATS as readonly string[]).includes(dateFormat ?? "") ? dateFormat as DateFormat : DEFAULT_DATETIME.dateFormat,
    timeFormat: (TIME_FORMATS as readonly string[]).includes(timeFormat ?? "") ? timeFormat as TimeFormat : DEFAULT_DATETIME.timeFormat,
  };
}

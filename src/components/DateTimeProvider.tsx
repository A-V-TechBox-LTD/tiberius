"use client";

import { createContext, useContext } from "react";
import { DEFAULT_DATETIME, formatCalendarDate, formatClock, formatDate, formatDateTime, formatRecent, formatTime, formatWeekday, parseCalendarDate, type CalendarDate, type DateTimePrefs } from "@/lib/datetime";

const DateTimeContext = createContext<DateTimePrefs>(DEFAULT_DATETIME);

export function DateTimeProvider({ prefs, children }: { prefs: DateTimePrefs; children: React.ReactNode }) {
  return <DateTimeContext.Provider value={prefs}>{children}</DateTimeContext.Provider>;
}

export function useDateTime() {
  const prefs = useContext(DateTimeContext);
  return {
    prefs,
    formatDate: (value: Date | string) => formatDate(value, prefs),
    formatDateTime: (value: Date | string) => formatDateTime(value, prefs),
    formatTime: (value: Date | string) => formatTime(value, prefs),
    formatWeekday: (value: Date | string) => formatWeekday(value, prefs),
    formatClock: (value: Date | string, seconds?: boolean) => formatClock(value, prefs, seconds),
    formatRecent: (value: Date | string) => formatRecent(value, prefs),
    formatCalendarDate: (date: CalendarDate) => formatCalendarDate(date, prefs),
    parseCalendarDate: (text: string) => parseCalendarDate(text, prefs.dateFormat),
  };
}

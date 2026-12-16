export interface IsoWeekInfo {
  week: number
  year: number
}

/**
 * ISO 8601-vecka och -veckoår. Måste räknas likadant på klient och server,
 * och speglar Postgres date_part('isoyear') / date_part('week').
 */
export function getIsoWeek(date: Date): IsoWeekInfo {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const isoYear = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return { week, year: isoYear }
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function getMonday(date: Date): Date {
  const d = startOfLocalDay(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  return d
}

export function getSunday(date: Date): Date {
  const monday = getMonday(date)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return sunday
}

export function isSameLocalDate(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate()
}

export interface IsoWeekRange extends IsoWeekInfo {
  monday: Date
  sunday: Date
}

/** Måndagen (lokal midnatt) för en ISO-vecka. Vecka 1 är veckan som innehåller 4 januari. */
export function getIsoWeekMonday(year: number, week: number): Date {
  const jan4 = new Date(year, 0, 4)
  const jan4Weekday = jan4.getDay() || 7
  const firstMonday = new Date(year, 0, 4 - (jan4Weekday - 1))
  const monday = new Date(firstMonday)
  monday.setDate(firstMonday.getDate() + (week - 1) * 7)
  return monday
}

export function getIsoWeekRange(year: number, week: number): IsoWeekRange {
  const monday = getIsoWeekMonday(year, week)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return { week, year, monday, sunday }
}

/** Sant om (year, week) är en riktig ISO-vecka, t.ex. är vecka 53 bara giltig vissa år. */
export function isValidIsoWeek(year: number, week: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(week)) return false
  if (week < 1 || week > 53) return false
  const actual = getIsoWeek(getIsoWeekMonday(year, week))
  return actual.week === week && actual.year === year
}

/** Flyttar en ISO-vecka ett antal veckor framåt/bakåt, även över årsskiftet. */
export function shiftIsoWeek(year: number, week: number, delta: number): IsoWeekInfo {
  const monday = getIsoWeekMonday(year, week)
  const target = new Date(monday)
  target.setDate(monday.getDate() + delta * 7)
  return getIsoWeek(target)
}

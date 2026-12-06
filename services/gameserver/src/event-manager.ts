import type { EventRow, EventSettings } from "./config/events.ts";
export type TimedEvent = "happyHour" | "partyBonus";
const ID: Record<TimedEvent, number> = { happyHour: 0, partyBonus: 1 };
/** Local-time match of one schedule row: every field that is not null must equal the clock. */
export function rowMatches(row: EventRow, date: Date) {
  const weekday = date.getDay() === 0 ? 7 : date.getDay();
  return (
    (row.dayOfMonth === null || row.dayOfMonth === date.getDate()) &&
    (row.dayOfWeek === null || row.dayOfWeek === weekday) &&
    (row.month === null || row.month === date.getMonth() + 1) &&
    (row.year === null || row.year === date.getFullYear()) &&
    row.hour === date.getHours() &&
    row.minute === date.getMinutes()
  );
}
/** The timed experience/drop events of DTData/EventManager.dat. One owner of the state (the GameServer process);
 * `tick` is called about once a second with the wall clock and returns what started or ended. */
export class EventManager {
  private readonly until: Record<TimedEvent, number> = { happyHour: 0, partyBonus: 0 };
  private lastMinute = -1;
  readonly settings: EventSettings;
  constructor(settings: EventSettings) {
    this.settings = settings;
  }
  active(kind: TimedEvent) {
    return this.until[kind] > 0;
  }
  /** Added to the experience rate of every player while Happy Hour runs. */
  get expBonus() {
    return this.active("happyHour") ? this.settings.happyHour.bonusExp : 0;
  }
  /** Added to the item drop percent while Happy Hour runs. */
  get dropBonus() {
    return this.active("happyHour") ? this.settings.happyHour.bonusDrop : 0;
  }
  /** Added to the experience rate of a player in a party while Party Bonus runs. */
  get partyBonus() {
    return this.active("partyBonus") ? this.settings.partyBonus.bonusPercent : 0;
  }
  tick(date: Date): { kind: TimedEvent; phase: "start" | "end" }[] {
    const changes: { kind: TimedEvent; phase: "start" | "end" }[] = [],
      now = date.getTime();
    for (const kind of Object.keys(ID) as TimedEvent[])
      if (this.until[kind] > 0 && now >= this.until[kind]) {
        this.until[kind] = 0;
        changes.push({ kind, phase: "end" });
      }
    const minute = Math.floor(now / 60000);
    if (minute === this.lastMinute || !this.settings.managerEnabled) return changes;
    this.lastMinute = minute;
    for (const kind of Object.keys(ID) as TimedEvent[]) {
      const own = this.settings[kind];
      if (!own.enabled || this.until[kind] > 0) continue;
      if (this.settings.schedule.some((row) => row.event === ID[kind] && rowMatches(row, date))) {
        this.until[kind] = now + own.durationMinutes * 60000;
        changes.push({ kind, phase: "start" });
      }
    }
    return changes;
  }
}

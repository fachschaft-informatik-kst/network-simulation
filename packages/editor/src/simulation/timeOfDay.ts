// A time of the simulation as Java's viewers write the wall clock's: its
// hours, minutes and seconds (SimpleDateFormat "HH:mm:ss"), with the
// milliseconds where the list of dropped frames has them
// (Lauscher.formatTimestamp), in the viewer's time zone.

const two = (value: number) => String(value).padStart(2, '0');

/** The time of day of the simulation's time `milliseconds`, its time 0 standing for `clock` (milliseconds since 1970). */
export function timeOfDay(clock: number, milliseconds: number, withMilliseconds = false): string {
  const at = new Date(clock + milliseconds);
  const text = `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  return withMilliseconds ? `${text}.${String(at.getMilliseconds()).padStart(3, '0')}` : text;
}

import type { DayLane, DayMark } from "@secondfire/core/secondfire-home";

export const portraitWidth = 36;
export const arrowSize = 18;
export const arrowInset = 15;
const gap = 5;

/** Measured in the same row as the lanes, including the portrait column. */
export function hourPositions(
  current: number,
  sizes: { width: number; title: number; clock: number; ticks: readonly number[] },
) {
  const { width, title, clock, ticks } = sizes;
  const x = (percent: number) => portraitWidth + ((width - portraitWidth) * percent) / 100;
  const line = x(current);
  // Only the badge can move at the two ends of the day. The line stays at the real minute.
  const clockLeft = Math.max(0, Math.min(width - clock, line - clock / 2));
  const clockRight = clockLeft + clock;
  const arrowLeft = width - arrowInset - arrowSize;
  const stacked = clockLeft < title + gap || clockRight + gap > arrowLeft;
  let previous = stacked ? 0 : title;
  const end = stacked ? width : arrowLeft;
  const tickLeft = ticks.map((size, index) => {
    const left = x((index + 1) * 20) - size / 2;
    const right = left + size;
    if (!size || left < previous + gap || right + gap > end) return null;
    if (left < clockRight + gap && right + gap > clockLeft) return null;
    previous = right;
    return left;
  });
  return { line, clockLeft, tickLeft, stacked };
}

export function phoneHours(day: readonly DayLane[], now: Date) {
  const firstHour = Math.max(0, Math.min(19, now.getHours() - 2));
  const begin = firstHour * 60;
  const end = begin + 300;
  const current = now.getHours() * 60 + now.getMinutes();
  const position = (minute: number) => Math.max(0, Math.min(100, (minute - begin) / 3));
  function span(mark: DayMark) {
    const open = mark.kind === "running" || mark.kind === "waiting";
    const start = mark.since ?? mark.from ?? current;
    const until = open ? current : (mark.from ?? current);
    if (until < begin || start >= end || until < start) return [];
    return [{ mark, left: position(start), width: position(until) - position(start), open }];
  }
  const lanes = day.flatMap(({ botId, marks }) => {
    const spans = marks.flatMap(span);
    if (!spans.length) return [];
    const nearest =
      spans.find((item) => item.open) ??
      spans.reduce((a, b) =>
        Math.abs((a.mark.from ?? current) - current) <= Math.abs((b.mark.from ?? current) - current)
          ? a
          : b,
      );
    return [{ botId, spans, nearest }];
  });
  return { firstHour, current: position(current), lanes: lanes.slice(0, 5) };
}

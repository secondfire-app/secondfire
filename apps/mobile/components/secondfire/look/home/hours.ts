import type { DayLane, DayMark } from "@secondfire/core/secondfire-home";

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

// @flow
import dayjs from './dayjs';

function clampDateInMonth(baseMonth: any, zeroBasedDayIndex: number) {
  const start = baseMonth.startOf('month');
  const maxDay = start.daysInMonth();
  const desiredDay = Math.max(1, Math.floor(zeroBasedDayIndex) + 1);
  return start.date(Math.min(desiredDay, maxDay));
}

export function calcNextOccurrenceForPeriod(
  period: SnoozePeriod
): Date {
  if (!period || typeof period !== 'object') {
    throw new Error('Invalid snooze period');
  }

  let occurrences = [];

  if (period.type === 'daily') {
    const today = dayjs();
    const tomorrow = dayjs().add(1, 'day');

    occurrences = [today, tomorrow];
  } else if (period.type === 'weekly') {
    if (!Array.isArray(period.days) || period.days.length === 0) {
      throw new Error('Weekly snooze period requires at least one weekday');
    }
    for (let weekIndex = 0; weekIndex < 2; weekIndex++) {
      for (const weekdayIndex of period.days) {
        occurrences.push(
          dayjs()
            .add(weekIndex, 'week')
            .day(weekdayIndex)
        );
      }
    }
  } else if (period.type === 'monthly') {
    const baseNow = dayjs();
    const thisMonth = clampDateInMonth(baseNow, period.day);
    const nextMonth = clampDateInMonth(
      baseNow.startOf('month').add(1, 'month'),
      period.day
    );

    occurrences = [thisMonth, nextMonth];
  } else if (period.type === 'yearly') {
    if (!Array.isArray(period.date) || period.date.length < 2) {
      throw new Error('Yearly snooze period requires [month, day]');
    }
    const baseNow = dayjs();
    const thisYearBase = baseNow.startOf('year').month(period.date[0]);
    const nextYearBase = baseNow
      .add(1, 'year')
      .startOf('year')
      .month(period.date[0]);
    const thisYear = clampDateInMonth(thisYearBase, period.date[1]);
    const nextYear = clampDateInMonth(nextYearBase, period.date[1]);

    occurrences = [thisYear, nextYear];
  }

  const now = dayjs().add(2, 'minute');

  occurrences = occurrences
    .map(occurrence => dayjsWithHour(occurrence, period.hour))
    .sort((a, b) => a.valueOf() - b.valueOf());

  const nextFutureOccurrence = occurrences.find(occurrence =>
    occurrence.isAfter(now)
  );

  if (!nextFutureOccurrence) {
    throw new Error("Can't find next future occurrence");
  }

  return nextFutureOccurrence.toDate();
}

function dayjsWithHour(aMoment: any, hour: number) {
  const safeHour = Number.isFinite(hour) ? hour : 9;
  const h = Math.floor(safeHour);
  const m = Math.round((safeHour - h) * 60);

  return aMoment
    .hours(h)
    .minutes(m)
    .seconds(0)
    .millisecond(0);
}

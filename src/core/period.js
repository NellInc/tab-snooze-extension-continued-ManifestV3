// @flow
import dayjs from './dayjs';

/*
    e.g. input
    {
        type: 'daily' | 'weekly' | 'monthly' | 'yearly',
        day: 22, OR date: [1, 2] OR days: [0,5,6]
        time: 23 // 11pm
    }
*/
export function calcNextOccurrenceForPeriod(
  period: SnoozePeriod
): Date {
  let occurrences = [];

  if (period.type === 'daily') {
    const today = dayjs();
    const tomorrow = dayjs().add(1, 'day');

    occurrences = [today, tomorrow];
  }

  if (period.type === 'weekly') {
    // occurences for this week and the next week
    for (let weekIndex = 0; weekIndex < 2; weekIndex++) {
      for (let weekdayIndex of period.days) {
        occurrences.push(
          dayjs()
            .add(weekIndex, 'week')
            .day(weekdayIndex)
        );
      }
    }
  }

  if (period.type === 'monthly') {
    const thisMonth = dayjs().date(period.day + 1); // +1, date() works not by index, by val
    const nextMonth = dayjs(thisMonth).add(1, 'month');

    occurrences = [thisMonth, nextMonth];
  }

  if (period.type === 'yearly') {
    const thisYear = dayjs()
      .month(period.date[0])
      .date(period.date[1] + 1); // +1, date() works not by index, by val
    const nextYear = dayjs(thisYear).add(1, 'year');

    occurrences = [thisYear, nextYear];
  }

  // Find the first occurence that is in the future //

  // we add 2 mins to 'now', to avoid accidently selecting an
  // occurence that has just passed a second ago.
  const now = dayjs().add(2, 'minute');

  // Add specific hour to occurrences
  occurrences = occurrences.map(occurrence =>
    dayjsWithHour(occurrence, period.hour)
  );

  const nextFutureOccurrence = occurrences.find(occurrence =>
    occurrence.isAfter(now)
  );

  if (!nextFutureOccurrence) {
    throw new Error("Can't find next future occurrence");
  }

  return nextFutureOccurrence.toDate();
}

function dayjsWithHour(aMoment: any, hour: number) {
  const h = Math.floor(hour);
  const m = Math.floor((hour - h) * 60); // 0.5h--> 30m

  return aMoment
    .hours(h)
    .minutes(m)
    .seconds(0);
}


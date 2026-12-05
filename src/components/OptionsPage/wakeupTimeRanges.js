// @flow
import dayjs from '../../core/dayjs';
import { getSettings } from '../../core/settings';

export type WakeupTimeRange = {
  title: string,
  maxDate: Object,
  dateFormat?: string,
};

export async function getWakeupTimeRanges(): Promise<
  Array<WakeupTimeRange>
> {
  const settings = await getSettings();

  return [
    {
      title: 'Today',
      maxDate: dayjs().endOf('day'),
      dateFormat: 'h:mm A',
    },
    {
      title: 'Tomorrow',
      maxDate: dayjs()
        .add(1, 'd')
        .endOf('day'),
      // dateFormat: 'h:mm a [tomorrow]',
    },
    {
      title: 'Later This Week',
      // TODO: Not sure what is it doing, but it uses weekday
      // Which should be locale aware but is not.
      maxDate: dayjs()
        .day(settings.weekEndDay)
        .startOf('day'), // before weekend
      // dateFormat: 'dddd',
    },
    {
      title: 'This Weekend',
      maxDate: futureDay(settings.weekStartDay).startOf('day'),
      // dateFormat: 'dddd',
    },
    {
      title: 'Next Week',
      maxDate: dayjs()
        .add(1, 'week')
        .endOf('week'),
      dateFormat: 'dddd [at] h:mm A',
    },
    {
      title: 'In Two Weeks',
      maxDate: dayjs()
        .add(2, 'weeks')
        .endOf('week'),
      dateFormat: 'LL [at] h:mm A',
    },
    {
      title: 'In Three Weeks',
      maxDate: dayjs()
        .add(3, 'weeks')
        .endOf('week'),
      dateFormat: 'LL [at] h:mm A',
    },
    {
      title: 'In One Month',
      maxDate: dayjs()
        .add(6, 'weeks')
        .endOf('week'),
      dateFormat: 'LL [at] h:mm A',
    },
    {
      title: 'In Two Months',
      maxDate: dayjs()
        .add(10, 'weeks')
        .endOf('week'),
      dateFormat: 'LL [at] h:mm A',
    },
    {
      title: 'In Three Months',
      maxDate: dayjs()
        .add(14, 'weeks')
        .endOf('week'),
      dateFormat: 'LL [at] h:mm A',
    },
    {
      title: 'In The Future',
      maxDate: dayjs(9999999999999), // year 2286 .....
      dateFormat: 'LL',
    },
  ];
}

function futureDay(day) {
  const thisWeekDay = dayjs().day(day);
  const now = dayjs();
  return now.isBefore(thisWeekDay)
    ? thisWeekDay
    : dayjs().day(7 + day);
}

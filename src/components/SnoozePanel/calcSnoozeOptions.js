// @flow
import dayjs from '../../core/dayjs';

export const SNOOZE_TYPE_REPEATED = 'periodically';
export const SNOOZE_TYPE_SPECIFIC_DATE = 'specific_date';

export type SnoozeOption = {
  id: string,
  title: string,
  icon: string,
  activeIcon: string,
  tooltip: string,
  when?: Date,
  isProFeature?: boolean,
};

export default function calcSnoozeOptions(
  settings: Settings
): Array<SnoozeOption> {
  // constants from user settings
  const {
    workdayEnd,
    weekStartDay,
    weekEndDay,
    workdayStart,
    laterTodayHoursDelta,
    somedayMonthsDelta,
  } = settings;

  const isVeryLateAtNight = dayjs().hour() <= 3;
  const isNightTime =
    dayjs().hour() >= workdayEnd || dayjs().hour() < 3;
  const isWeekend =
    dayjs().day() === weekEndDay ||
    dayjs().day() === (weekEndDay + 1) % 7;

  const roundDate = momentDate =>
    momentDate
      .minutes(0)
      .seconds(0)
      .millisecond(0);

  const dayStart = momentDate =>
    roundDate(momentDate.hour(workdayStart));

  const laterTodayTime = dayjs().add(laterTodayHoursDelta, 'hours');
  const thisEveningTime = roundDate(
    dayjs().hour() >= workdayEnd
      ? dayjs()
          .add(1, 'day')
          .hour(workdayEnd)
      : dayjs().hour(workdayEnd)
  );
  const tomorrowTime = isVeryLateAtNight
    ? dayStart(dayjs()) // if its very late, tomorrow = today.
    : dayStart(dayjs().add(1, 'days'));
  const weekendTime = isWeekend
    ? dayStart(dayjs().day(7 + weekEndDay)) // choose next weekend
    : dayStart(dayjs().day(weekEndDay));
  const nextWeekTime = dayStart(dayjs().day(weekStartDay + 7)); // next day which start the week
  const inAMonthTime = dayStart(dayjs().add(1, 'months'));
  const somedayTime = dayStart(
    dayjs().add(somedayMonthsDelta, 'months')
  );

  return [
    {
      id: 'later',
      title: 'Later Today',
      icon: require('./icons/coffee.svg'),
      activeIcon: require('./icons/coffee_white.svg'),
      tooltip: `${laterTodayTime.calendar()} (${laterTodayHoursDelta} hours from now)`,
      when: laterTodayTime.toDate(),
    },
    {
      id: 'evening',
      title: isNightTime ? 'Tomorrow Eve' : 'This Evening',
      icon: require('./icons/moon.svg'),
      activeIcon: require('./icons/moon_white.svg'),
      tooltip: thisEveningTime.calendar(),
      when: thisEveningTime.toDate(),
    },
    {
      id: 'tomorrow',
      title: 'Tomorrow',
      icon: require('./icons/sun.svg'),
      activeIcon: require('./icons/sun_white.svg'),
      tooltip: tomorrowTime.calendar(),
      when: tomorrowTime.toDate(),
    },
    {
      id: 'weekend',
      title: isWeekend ? 'Next Weekend' : 'This Weekend',
      icon: require('./icons/soffa.svg'),
      activeIcon: require('./icons/soffa_white.svg'),
      tooltip: weekendTime.calendar(),
      when: weekendTime.toDate(),
    },
    {
      id: 'next_week',
      title: 'Next Week',
      icon: require('./icons/breifcase.svg'),
      activeIcon: require('./icons/breifcase_white.svg'),
      tooltip: nextWeekTime.calendar(),
      when: nextWeekTime.toDate(),
    },
    {
      id: 'in_a_month',
      title: 'In a Month',
      icon: require('./icons/mailbox.svg'),
      activeIcon: require('./icons/mailbox_white.svg'),
      tooltip: inAMonthTime.format('LL'),
      when: inAMonthTime.toDate(),
    },
    {
      id: 'someday',
      title: 'Someday',
      icon: require('./icons/pine.svg'),
      activeIcon: require('./icons/pine_white.svg'),
      tooltip: `${somedayTime.format(
        'LL'
      )} (${somedayMonthsDelta} months from now)`,
      when: somedayTime.toDate(),
    },
    {
      id: SNOOZE_TYPE_REPEATED,
      title: 'Repeatedly',
      icon: require('./icons/refresh.svg'),
      activeIcon: require('./icons/refresh_white.svg'),
      tooltip: 'Open this tab on a periodic basis',
      isProFeature: true,
    },
    {
      id: SNOOZE_TYPE_SPECIFIC_DATE,
      title: 'Pick a Date',
      icon: require('./icons/calendar.svg'),
      activeIcon: require('./icons/calendar_white.svg'),
      tooltip: 'Select a specific date & time',
    },
  ];
}

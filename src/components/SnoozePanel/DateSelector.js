// @flow
import React, { Component } from 'react';
import styled from 'styled-components';
import dayjs from '../../core/dayjs';
import SnoozeModal from './SnoozeModal';
import Button from './Button';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/dist/style.css';
import './MyDayPickerStyle.css';
import { HourOptions } from './periodOptions';
import { getSettings } from '../../core/settings';

type Props = { visible: boolean, onDateSelected: Date => void };
type State = {
  selectedDate: any,
  selectedHour: number,
  month: Date,
};

export default class DateSelector extends Component<Props, State> {
  state = {
    selectedDate: new Date(),
    selectedHour: 9,
    month: new Date(),
  };

  constructor(props: Props) {
    super(props);

    getSettings().then(settings =>
      this.setState({ selectedHour: settings.workdayStart })
    );
  }

  onSnoozeClicked() {
    const { onDateSelected } = this.props;
    const { selectedDate, selectedHour } = this.state;

    // combine date + time, and handle half-hour increments cleanly (e.g. 9.5 => 09:30:00.000)
    const wholeHour = Math.floor(selectedHour);
    const mins = Math.round((selectedHour - wholeHour) * 60);
    let selectedMoment = dayjs(selectedDate)
      .hour(wholeHour)
      .minute(mins)
      .second(0)
      .millisecond(0);

    const minFuture = dayjs().add(1, 'minute');
    if (selectedMoment.isBefore(minFuture)) {
      selectedMoment = minFuture;
    }

    onDateSelected(selectedMoment.toDate());
  }

  render() {
    const { visible } = this.props;
    const { selectedDate, selectedHour, month } = this.state;

    return (
      <SnoozeModal visible={visible}>
        <Root>
          <Navbar
            hour={selectedHour}
            onHourChange={hour =>
              this.setState({ selectedHour: hour })
            }
            gotoToday={() => {
              const today = new Date();
              this.setState({ selectedDate: today, month: today });
            }}
            month={month}
            onNextClick={() =>
              this.setState({
                month: dayjs(month).add(1, 'month').toDate(),
              })
            }
            onPreviousClick={() => {
              const prevMonth = dayjs(month).subtract(1, 'month');
              const currentMonth = dayjs().startOf('month');
              if (prevMonth.isBefore(currentMonth)) {
                return;
              }
              this.setState({ month: prevMonth.toDate() });
            }}
          />
          <MyDayPicker
            mode="single"
            selected={selectedDate}
            onSelect={date => {
              if (date) {
                this.setState({ selectedDate: date, month: date });
              }
            }}
            month={month}
            onMonthChange={newMonth => this.setState({ month: newMonth })}
            disabled={{ before: dayjs().startOf('day').toDate() }}
            showOutsideDays
            fixedWeeks
          />
          <SaveButton onMouseDown={this.onSnoozeClicked.bind(this)}>
            SNOOZE
          </SaveButton>
        </Root>
      </SnoozeModal>
    );
  }
}

const Navbar = ({
  hour,
  onHourChange,
  gotoToday,
  month,
  onNextClick,
  onPreviousClick,
}) => (
  <NavbarDiv>
    <NavButton onClick={() => onPreviousClick()}>
      <img src={require('./icons/left.svg')} alt="Previous Month" />
    </NavButton>
    {/* Function also as Today button */}
    <MonthName onClick={gotoToday}>
      {dayjs(month).format('MMMM YYYY')}
    </MonthName>
    <NavButton onClick={() => onNextClick()}>
      <img src={require('./icons/right.svg')} alt="Next Month" />
    </NavButton>
    <HourOptions
      value={hour}
      onChange={onHourChange}
      style={{ marginLeft: 6 }}
    />
  </NavbarDiv>
);

const Root = styled.div`
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: strech;
`;

const MyDayPicker = styled(DayPicker)`
  flex: 1;
`;

const SaveButton = styled(Button)`
  width: 100%;
  margin-top: 10px;
`;

const NAVBAR_HEIGHT = '40px';
const NavbarDiv = styled.div`
  display: flex;
  align-items: center;
  height: ${NAVBAR_HEIGHT};
  margin-bottom: 8px;
`;

const NavButton = styled.button`
  cursor: pointer;
  border: none;
  border-radius: 5px;
  height: ${NAVBAR_HEIGHT};
  width: ${NAVBAR_HEIGHT};
  :hover {
    background-color: #f1f1f1;
  }
  :active {
    background-color: #ddd;
  }
`;

const MonthName = styled(NavButton)`
  width: auto;
  font-weight: 400;
  font-size: 20px;
  flex: 1;
`;

import React from 'react';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';

// Start and end time input of the event forms.
export default function LazyDatePicker(props) {
  return (
    <DatePicker
      showTimeInput
      dateFormat="dd MMM yyyy, h:mm aa"
      className="modern-datetime-input w-full"
      calendarClassName="modern-datepicker-calendar"
      popperClassName="modern-datepicker-popper"
      popperPlacement="bottom-start"
      required
      {...props}
    />
  );
}

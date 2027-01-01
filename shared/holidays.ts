/**
 * NSE trading holidays in 2027 that fall on weekdays, copied on 1 Jan 2027 from
 * zerodha.com/marketintel/holiday-calendar. Same 10 dates as other brokers' lists citing NSE
 * circular FAOP78112 (22 Dec 2026); the circular itself has not been read in full. Check the
 * currency and commodity calendars separately if those are added, and add next year's list.
 */
export const NSE_HOLIDAYS = new Set([
  '2027-01-26', '2027-03-10', '2027-03-22', '2027-03-26', '2027-04-14', '2027-04-15', '2027-04-19', '2027-05-17', '2027-06-16',
  // Diwali: only the short Muhurat session, which this app does not model.
  '2027-10-29',
]);

/** NYSE full-day closures in 2027, from nyse.com/markets/hours-calendars. The 1pm close on 26 Nov is not modelled. */
export const NYSE_HOLIDAYS = new Set([
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

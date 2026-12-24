import type { Application, ApplicantSeat } from '@/assets/types/datatypes';
import { tableInWords } from '@/utils/placementChange';
import { getFormattedDate } from '@/utils/utils';

export function outcomeHeadline(application: Pick<Application, 'outcome'>): string | null {
  if (application.outcome === 'has_a_table') return 'You have a table';
  if (application.outcome === 'not_assigned') return 'You did not get assigned';
  return null;
}

export function seatLine(seat: ApplicantSeat): string {
  const where = [tableInWords(seat.tableCode, seat.tableChoice), seat.location]
    .filter(Boolean)
    .join(', ');
  return `${getFormattedDate(seat.date)}: ${where}`;
}

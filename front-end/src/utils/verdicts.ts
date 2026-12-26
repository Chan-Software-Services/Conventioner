import { ApplicationStatus, type Application } from '@/assets/types/datatypes';
import { getFormattedTimestamp } from '@/utils/utils';

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  [ApplicationStatus.Open]: 'Open',
  [ApplicationStatus.UnderReview]: 'Open',
  [ApplicationStatus.ReviewerApproved]: 'Approved',
  [ApplicationStatus.ReviewerRejected]: 'Rejected',
  [ApplicationStatus.NeedsFollowUp]: 'Needs follow-up',
  [ApplicationStatus.Unassigned]: 'Unassigned',
  [ApplicationStatus.Assigned]: 'Assigned',
  [ApplicationStatus.AssignmentSent]: 'Assignment sent',
  [ApplicationStatus.VendorAccepted]: 'Accepted',
  [ApplicationStatus.VendorRefused]: 'Refused',
  [ApplicationStatus.Cancelled]: 'Cancelled',
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as ApplicationStatus] ?? status;
}

const STATUS_TONES: Record<ApplicationStatus, string> = {
  [ApplicationStatus.Open]: 'informational',
  [ApplicationStatus.UnderReview]: 'informational',
  [ApplicationStatus.ReviewerApproved]: 'positive',
  [ApplicationStatus.ReviewerRejected]: 'destructive',
  [ApplicationStatus.NeedsFollowUp]: 'attention',
  [ApplicationStatus.Unassigned]: 'neutral',
  [ApplicationStatus.Assigned]: 'informational',
  [ApplicationStatus.AssignmentSent]: 'neutral',
  [ApplicationStatus.VendorAccepted]: 'positive',
  [ApplicationStatus.VendorRefused]: 'destructive',
  [ApplicationStatus.Cancelled]: 'neutral',
};

export function statusChip(status: string): string {
  return `chip chip--${STATUS_TONES[status as ApplicationStatus] ?? 'neutral'}`;
}

type Verdicted = Pick<Application, 'status' | 'verdictBy' | 'verdictAt' | 'verdictReason'> & {
  review: Pick<Application['review'], 'undecided'>;
};

export function isDecided(application: {
  review: Pick<Application['review'], 'undecided'>;
}): boolean {
  return !application.review.undecided;
}

export function verdictGiverLine(application: Verdicted): string | null {
  const by = application.verdictBy;
  if (!isDecided(application) || !by) return null;
  const verb = statusLabel(application.status);
  if (by.kind === 'rule') {
    return application.verdictReason
      ? `${verb} automatically: ${application.verdictReason}`
      : `${verb} automatically`;
  }
  if (!by.email) return null;
  const when = application.verdictAt ? `, ${getFormattedTimestamp(application.verdictAt)}` : '';
  return `${verb} by ${by.email}${when}`;
}

export function verdictLine(application: Verdicted): string | null {
  if (!isDecided(application)) return null;
  return verdictGiverLine(application) ?? statusLabel(application.status);
}

export function addedLine(application: Pick<Application, 'addedBy' | 'addedAt'>): string | null {
  const by = application.addedBy?.email;
  if (!by) return null;
  const when = application.addedAt ? `, ${getFormattedTimestamp(application.addedAt)}` : '';
  return `Added by ${by}${when}`;
}

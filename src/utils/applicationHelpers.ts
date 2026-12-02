import { ApplicationItem, ApplicationStatus } from '../types';

export const MAX_APPLICATION_TIMELINE_ENTRIES = 15;

export type ApplicationTimelineEntry = ApplicationItem['timeline'][number];

export function isTerminalApplicationStatus(status: ApplicationStatus): boolean {
  return status === 'Approved' || status === 'Rejected';
}

export function canUserModifyApplication(
  status: ApplicationStatus,
  userRole?: string | null,
): boolean {
  return !isTerminalApplicationStatus(status) || userRole === 'admin';
}

export function sliceApplicationTimeline(
  timeline: ApplicationTimelineEntry[],
): ApplicationTimelineEntry[] {
  if (timeline.length <= MAX_APPLICATION_TIMELINE_ENTRIES) {
    return timeline;
  }
  return timeline.slice(-MAX_APPLICATION_TIMELINE_ENTRIES);
}

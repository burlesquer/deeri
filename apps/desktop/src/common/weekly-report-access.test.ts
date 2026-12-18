import { describe, expect, it } from 'vitest';
import { PANEL_ROUTES } from './routes';
import {
  isWeeklyReportRoute,
  NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE,
  NEEDS_WEEKLY_REPORT_MANAGER_NOTICE,
  resolveWeeklyReportRoute,
  weeklyReportAccess,
  weeklyReportErrorFallback,
} from './weekly-report-access';

const MEMBER = { inTeam: true, isManager: false };
const MANAGER = { inTeam: true, isManager: true };
const SOLO = { inTeam: false, isManager: false };
const ROUTES = ['weekly-report-write', 'weekly-report-status', 'weekly-report-collect', 'weekly-report-admin'] as const;

describe('resolveWeeklyReportRoute', () => {
  it('covers the four weekly report screens', () => {
    expect(PANEL_ROUTES.filter(isWeeklyReportRoute)).toEqual(ROUTES);
  });

  it('sends a team-less user to the member screen with a notice', () => {
    for (const route of ROUTES) {
      expect(resolveWeeklyReportRoute(route, SOLO)).toEqual({ route: 'team', notice: NEEDS_TEAM_FOR_WEEKLY_REPORT_NOTICE });
    }
  });

  it('opens writing and status for everyone in a team', () => {
    expect(resolveWeeklyReportRoute('weekly-report-write', MEMBER)).toEqual({ route: 'weekly-report-write', notice: null });
    expect(resolveWeeklyReportRoute('weekly-report-status', MEMBER)).toEqual({ route: 'weekly-report-status', notice: null });
  });

  it('keeps collecting and settings for the weekly report manager', () => {
    const home = { route: 'weekly-report-write', notice: NEEDS_WEEKLY_REPORT_MANAGER_NOTICE };
    expect(resolveWeeklyReportRoute('weekly-report-collect', MEMBER)).toEqual(home);
    expect(resolveWeeklyReportRoute('weekly-report-admin', MEMBER)).toEqual(home);
    expect(resolveWeeklyReportRoute('weekly-report-collect', MANAGER).route).toBe('weekly-report-collect');
    expect(resolveWeeklyReportRoute('weekly-report-admin', MANAGER).route).toBe('weekly-report-admin');
  });

  it('leaves other screens alone, including the member screen itself', () => {
    expect(resolveWeeklyReportRoute('team', SOLO)).toEqual({ route: 'team', notice: null });
    expect(resolveWeeklyReportRoute('parking-apply', SOLO)).toEqual({ route: 'parking-apply', notice: null });
  });
});

describe('weeklyReportErrorFallback', () => {
  it('moves away when the server says the role is gone', () => {
    expect(weeklyReportErrorFallback('NOT_IN_TEAM', 'weekly-report-write')?.route).toBe('team');
    expect(weeklyReportErrorFallback('FORBIDDEN', 'weekly-report-collect')?.route).toBe('weekly-report-write');
  });

  it('stays for errors the screen should show itself', () => {
    expect(weeklyReportErrorFallback('FORBIDDEN', 'weekly-report-write')).toBeNull();
    expect(weeklyReportErrorFallback('WEEKLY_REPORT_CLOSED', 'weekly-report-write')).toBeNull();
  });
});

describe('weeklyReportAccess', () => {
  it('treats a signed-out user as outside any team', () => {
    expect(weeklyReportAccess(null)).toEqual(SOLO);
  });
});

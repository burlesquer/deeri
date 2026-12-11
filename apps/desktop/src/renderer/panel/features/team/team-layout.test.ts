import { describe, expect, it } from 'vitest';
import {
  ERROR_NOTICE_ALLOWANCE,
  PANEL_MAX_HEIGHT,
  TEAM_HEAD_HEIGHT,
  teamPageSizes,
  teamScreenHeight,
} from './team-layout';

/** 작업 표시줄을 뺀 768px 노트북 화면의 작업 영역 */
const LAPTOP_WORK_AREA = 720;

describe('team screen layout budget', () => {
  it('fits full pages of requests and members plus an error notice inside the window cap', () => {
    const sizes = teamPageSizes(true);

    const height = teamScreenHeight({ requestRows: sizes.requests, memberRows: sizes.members });

    expect(height + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(PANEL_MAX_HEIGHT);
  });

  it('fits a full page of members plus an error notice when there are no requests', () => {
    const sizes = teamPageSizes(false);

    const height = teamScreenHeight({ requestRows: 0, memberRows: sizes.members });

    expect(height + ERROR_NOTICE_ALLOWANCE).toBeLessThanOrEqual(PANEL_MAX_HEIGHT);
  });

  it('fits a full page of members without requests even on a 768px-tall laptop', () => {
    const sizes = teamPageSizes(false);

    expect(teamScreenHeight({ requestRows: 0, memberRows: sizes.members })).toBeLessThanOrEqual(LAPTOP_WORK_AREA);
  });

  it('fits the admin view with both lists full on a 768px-tall laptop while no error is showing', () => {
    const sizes = teamPageSizes(true);

    expect(teamScreenHeight({ requestRows: sizes.requests, memberRows: sizes.members })).toBeLessThanOrEqual(
      LAPTOP_WORK_AREA,
    );
  });

  it('counts the head box with the note line under the title: title 30 + note 15 + code row 35', () => {
    const border = 6;
    const padding = 24;
    const gap = 8;
    const shadow = 4;

    expect(TEAM_HEAD_HEIGHT).toBe(border + padding + 30 + 15 + gap + 35 + shadow);
  });

  it('uses the room it has: one more row would not fit', () => {
    const withRequests = teamPageSizes(true);
    const alone = teamPageSizes(false);

    expect(
      teamScreenHeight({ requestRows: withRequests.requests, memberRows: withRequests.members + 1 }) +
        ERROR_NOTICE_ALLOWANCE,
    ).toBeGreaterThan(PANEL_MAX_HEIGHT);
    expect(teamScreenHeight({ requestRows: 0, memberRows: alone.members + 1 })).toBeGreaterThan(LAPTOP_WORK_AREA);
  });

  it('shows fewer members per page while the request section is on screen', () => {
    expect(teamPageSizes(true).members).toBeLessThan(teamPageSizes(false).members);
    expect(teamPageSizes(true).requests).toBeGreaterThan(0);
  });

  it('grows by one row height plus one border per extra row', () => {
    const base = teamScreenHeight({ requestRows: 0, memberRows: 3 });

    expect(teamScreenHeight({ requestRows: 0, memberRows: 4 }) - base).toBe(55);
  });

  it('adds nothing for the request section when there are no requests', () => {
    const without = teamScreenHeight({ requestRows: 0, memberRows: 5 });

    expect(teamScreenHeight({ requestRows: 1, memberRows: 5 })).toBeGreaterThan(without);
  });
});

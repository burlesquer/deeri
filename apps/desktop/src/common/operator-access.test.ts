import { describe, expect, it } from 'vitest';
import { OPERATOR_ONLY_NOTICE, operatorErrorFallback, resolveOperatorRoute } from './operator-access';

describe('resolveOperatorRoute', () => {
  it('opens the operator screen for the operator only', () => {
    expect(resolveOperatorRoute('operator', true)).toEqual({ route: 'operator', notice: null });
    expect(resolveOperatorRoute('operator', false)).toEqual({ route: 'profile', notice: OPERATOR_ONLY_NOTICE });
  });

  it('leaves other routes alone', () => {
    expect(resolveOperatorRoute('team', false)).toEqual({ route: 'team', notice: null });
  });
});

describe('operatorErrorFallback', () => {
  it('sends a refused operator back to their profile and shows other errors in place', () => {
    expect(operatorErrorFallback('FORBIDDEN')).toEqual({ route: 'profile', notice: OPERATOR_ONLY_NOTICE });
    expect(operatorErrorFallback('NETWORK')).toBeNull();
    expect(operatorErrorFallback('VALIDATION')).toBeNull();
  });
});

import { describe, expect, test } from 'vitest';
import {
  asEnvelope,
  failureMessage,
  isIparkingLoginUrl,
  isIparkingSignedInUrl,
  isLoginRejected,
  isSameDocument,
  parseCount,
  productIndex,
  resultList,
  toCars,
  toCoupons,
} from './mapping';

describe('isIparkingSignedInUrl', () => {
  test('accepts inner pages and nothing else', () => {
    expect(isIparkingSignedInUrl('http://members.iparking.co.kr/html/home.html')).toBe(true);
    expect(isIparkingSignedInUrl('http://members.iparking.co.kr/html/car-search-list.html?x=1')).toBe(true);
    expect(isIparkingSignedInUrl('http://members.iparking.co.kr/html/login.html')).toBe(false);
    expect(isIparkingSignedInUrl('http://members.iparking.co.kr/#!')).toBe(false);
    expect(isIparkingSignedInUrl('http://evil.example/html/home.html')).toBe(false);
    expect(isIparkingSignedInUrl('http://members.iparking.co.kr.evil.example/html/home.html')).toBe(false);
    expect(isIparkingSignedInUrl('not a url')).toBe(false);
  });
});

describe('login screen', () => {
  test('tells the login screen from inner pages and other sites', () => {
    expect(isIparkingLoginUrl('http://members.iparking.co.kr/#!')).toBe(true);
    expect(isIparkingLoginUrl('http://members.iparking.co.kr/html/login.html')).toBe(true);
    expect(isIparkingLoginUrl('http://members.iparking.co.kr/html/home.html')).toBe(false);
    expect(isIparkingLoginUrl('chrome-error://chromewebdata/')).toBe(false);
    expect(isIparkingLoginUrl('about:blank')).toBe(false);
    expect(isIparkingLoginUrl('not a url')).toBe(false);
  });

  test('sees addresses that differ only after the #', () => {
    expect(isSameDocument('http://members.iparking.co.kr/#!', 'http://members.iparking.co.kr/#!')).toBe(true);
    expect(isSameDocument('http://members.iparking.co.kr/', 'http://members.iparking.co.kr/#!')).toBe(true);
    expect(isSameDocument('http://members.iparking.co.kr/html/home.html', 'http://members.iparking.co.kr/#!')).toBe(false);
    expect(isSameDocument('about:blank', 'http://members.iparking.co.kr/#!')).toBe(false);
  });

  test('treats only refused credentials as a rejected login', () => {
    expect(isLoginRejected({ result: '2002' })).toBe(true);
    expect(isLoginRejected({ code: '2042' })).toBe(true);
    expect(isLoginRejected({ result: '0000' })).toBe(false);
    expect(isLoginRejected({ result: '1001', resultMessage: '서버 오류' })).toBe(false);
    expect(isLoginRejected({ result: 2002 })).toBe(false);
    expect(isLoginRejected(null)).toBe(false);
    expect(isLoginRejected('2002')).toBe(false);
  });
});

describe('coupons', () => {
  test('parses counts and leaves non-numbers as null', () => {
    expect(parseCount(' 1,234 ')).toBe(1234);
    expect(parseCount('0')).toBe(0);
    expect(parseCount('무제한')).toBeNull();
    expect(parseCount('')).toBeNull();
  });

  test('maps cards to coupons', () => {
    expect(toCoupons([{ key: 'K1', name: ' 1시간권 ', remaining: '32', usedToday: '무제한' }])).toEqual([
      { key: 'K1', name: '1시간권', remaining: 32, usedToday: null },
    ]);
    expect(toCoupons([])).toEqual([]);
  });

  test('gives up when a card lost its key, name or count cells', () => {
    const card = { key: 'K1', name: '1시간권', remaining: '1', usedToday: '0' };
    expect(toCoupons([{ ...card, key: null }])).toBeNull();
    expect(toCoupons([{ ...card, name: '  ' }])).toBeNull();
    expect(toCoupons([card, { ...card, remaining: null }])).toBeNull();
    expect(toCoupons([{ ...card, usedToday: null }])).toBeNull();
  });
});

describe('api envelopes', () => {
  test('reads only object bodies', () => {
    expect(asEnvelope(null)).toEqual({});
    expect(asEnvelope('0000')).toEqual({});
    expect(asEnvelope({ result: '0000' }).result).toBe('0000');
  });

  test('takes the failure message, squashed', () => {
    expect(failureMessage({ resultMessage: ' 잔여 수량이\n 없습니다 ' })).toBe('잔여 수량이 없습니다');
    expect(failureMessage({ resultMessage: '  ' })).toBeNull();
    expect(failureMessage({ resultMessage: 3 })).toBeNull();
    expect(failureMessage(undefined)).toBeNull();
  });

  test('lists results only for a successful response', () => {
    expect(resultList({ result: '0000', resultData: [{ a: 1 }, null, 'x'] })).toEqual([{ a: 1 }]);
    expect(resultList({ result: '9999', resultData: [] })).toBeNull();
    expect(resultList({ result: '0000', resultData: {} })).toBeNull();
  });
});

describe('cars and products', () => {
  test('joins the response with what the screen lets you pick', () => {
    const list = [
      { car_number: '12가3456', TF: 'T', enter_datetime: '2026-12-10 09:00' },
      { car_number: '34나3456', TF: 'F' },
    ];
    expect(toCars(list, [true, false])).toEqual([
      { carNumber: '12가3456', exact: true, enteredAt: '2026-12-10 09:00', selectable: true },
      { carNumber: '34나3456', exact: false, enteredAt: '', selectable: false },
    ]);
  });

  test('refuses a list with an entry that has no car number, so row numbers never shift', () => {
    expect(toCars([{ TF: 'T' }, { car_number: '12가3456' }], [true, true])).toBeNull();
    expect(toCars([{ car_number: ' ' }], [true])).toBeNull();
    expect(toCars([], [])).toEqual([]);
  });

  test('finds a coupon row by its key', () => {
    const list = [{ discount_key: 11 }, { discount_key: 'K2' }];
    expect(productIndex(list, '11')).toBe(0);
    expect(productIndex(list, 'K2')).toBe(1);
    expect(productIndex(list, 'K3')).toBe(-1);
  });
});

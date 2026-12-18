import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DateField, type DateFieldProps } from './DateField';
import { PickerGroup } from './PickerGroup';
import { TimeField } from './TimeField';

const ignore = (): void => undefined;
const render = (field: ReactNode): string => renderToStaticMarkup(createElement(PickerGroup, { className: 'field-pair', children: field }));
const date = (patch: Partial<DateFieldProps> = {}): string =>
  render(createElement(DateField, { label: '시작일', value: '2001-12-18', onChange: ignore, ...patch }));

describe('DateField, TimeField', () => {
  it('never leaves the picking to the window the browser draws', () => {
    const html = date() + render(createElement(TimeField, { label: '시간', value: '17:30', onChange: ignore }));

    expect(html).not.toMatch(/type="(date|time)"/);
    expect(html).toContain('value="2001.12.18(화)"');
    expect(html).toContain('value="17:30"');
  });

  it('starts closed, with a button that names what it picks', () => {
    const html = date();

    expect(html).toContain('aria-label="시작일 고르기" aria-expanded="false"');
    expect(html).not.toContain('class="pick-list"');
  });

  it('shows what an empty field means', () => {
    expect(date({ value: '', emptyLabel: '종료일 없음' })).toContain('placeholder="종료일 없음"');
  });

  it('ties the error to the field', () => {
    const html = date({ error: '날짜를 다시 확인해 주세요.' });
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];

    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}" role="alert"`);
  });

  it('locks both the field and its button', () => {
    expect(date({ disabled: true }).match(/disabled=""/g)).toHaveLength(2);
  });

  it('keeps the name for screen readers when compact', () => {
    expect(date({ compact: true })).toMatch(/<label class="visually-hidden"[^>]*>시작일<\/label>/);
  });
});

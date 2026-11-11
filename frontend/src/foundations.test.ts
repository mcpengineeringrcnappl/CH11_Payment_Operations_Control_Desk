import { describe, expect, it } from 'vitest';
import { money } from './api';
import { topics } from './learning';

describe('Exact money formatting', () => {
  it('formats integer cents without floating-point arithmetic', () => {
    expect(money(1, 'USD')).toBe('$0.01');
    expect(money(12845000, 'USD')).toBe('$128,450.00');
    expect(money(9250000, 'EUR')).toBe('€92,500.00');
    expect(money(9007199254740991n, 'USD')).toBe('$90,071,992,547,409.91');
  });
});

describe('Learning coverage', () => {
  it('has each requested left-menu topic', () => {
    expect(topics.map(topic => topic.label)).toEqual(expect.arrayContaining(['About this Project', 'Explain the Code', 'Tools & Frameworks', 'Term Glossary']));
  });
  for (const topic of topics) it(`has seven valid questions for ${topic.label}`, () => {
    expect(topic.questions.length).toBeGreaterThanOrEqual(7);
    expect(new Set(topic.questions.map(item => item.question)).size).toBe(topic.questions.length);
    for (const item of topic.questions) {
      expect(item.options).toHaveLength(3);
      expect(item.options[item.correct]).toBeTruthy();
      expect(item.explanation.length).toBeGreaterThan(20);
    }
  });
});
'use strict';

const { createBinder, limitClause, likeFilter, compareFilter, sortClause } = require('../../../api/helpers/aql');

describe('createBinder', () => {
  test('hands out numbered placeholders and keeps the values', () => {
    const b = createBinder();
    expect(b.bind('a')).toBe('@v0');
    expect(b.bind(5)).toBe('@v1');
    expect(b.vars).toEqual({ v0: 'a', v1: 5 });
  });
});

describe('limitClause', () => {
  test('offset and limit', () => {
    const b = createBinder();
    expect(limitClause(b, '2', '10')).toBe('LIMIT @v0, @v1');
    expect(b.vars).toEqual({ v0: 2, v1: 10 });
  });

  test('limit only', () => {
    const b = createBinder();
    expect(limitClause(b, null, 7)).toBe('LIMIT @v0');
    expect(b.vars).toEqual({ v0: 7 });
  });

  test('offset only is refused: empty clause and the callback is called', () => {
    const b = createBinder();
    const warn = jest.fn();
    expect(limitClause(b, 3, null, warn)).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(b.vars).toEqual({});
  });

  test('offset only without a callback, and neither value', () => {
    const b = createBinder();
    expect(limitClause(b, 3, null)).toBe('');
    expect(limitClause(b, null, null)).toBe('');
  });
});

describe('filters', () => {
  test('likeFilter binds the value, never pastes it', () => {
    const b = createBinder();
    const q = likeFilter(b, 'doc.title', 'x") || true //');
    expect(q).toBe('FILTER LIKE(doc.title, CONCAT("%", @v0, "%"), true)');
    expect(q).not.toContain('true //');
    expect(b.vars.v0).toBe('x") || true //');
  });

  test('likeFilter turns the value into a string', () => {
    const b = createBinder();
    likeFilter(b, 'doc.n', 12);
    expect(b.vars.v0).toBe('12');
  });

  test('compareFilter', () => {
    const b = createBinder();
    expect(compareFilter(b, 'doc.status', '!=', 'DOWN')).toBe('FILTER doc.status != @v0');
    expect(b.vars.v0).toBe('DOWN');
  });
});

describe('sortClause', () => {
  test('defaults', () => {
    expect(sortClause('doc', null, null, 'time_started', 'DESC')).toBe('SORT doc.time_started DESC');
  });

  test('swagger enum value and direction', () => {
    expect(sortClause('doc', 'VENUE_NAME', 'ASC', 'time_started', 'DESC')).toBe('SORT doc.venue_name ASC');
  });

  test('refuses a field that is not a plain attribute name', () => {
    expect(() => sortClause('doc', 'x RETURN 1 //', null, 'a', 'ASC')).toThrow('Invalid sort_by');
  });

  test('refuses a direction other than ASC or DESC', () => {
    expect(() => sortClause('doc', null, 'ASC; REMOVE', 'a', 'ASC')).toThrow('Invalid sort');
  });
});

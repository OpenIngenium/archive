'use strict';

/**
 * Helpers that build AQL with bind variables, so that request values are never
 * pasted into query text.
 *
 *   const b = createBinder();
 *   const q = `FOR doc IN c ${likeFilter(b, 'doc.title', title)} RETURN doc`;
 *   await db.query(q, b.vars, {...});
 */

const SORT_FIELD = /^[a-z_]+$/;
const SORT_DIRECTIONS = ['ASC', 'DESC'];

/** Collects bind variables and hands out their `@name` placeholders. */
const createBinder = () => {
  const vars = {};
  let index = 0;
  return {
    vars,
    bind: (value) => {
      const name = `v${index++}`;
      vars[name] = value;
      return `@${name}`;
    },
  };
};

/**
 * LIMIT clause. Only offset without limit is not supported: an empty clause is returned and
 * onOffsetOnly (optional) is called so the caller can log it.
 */
const limitClause = (binder, offset, limit, onOffsetOnly) => {
  if (offset !== null && limit !== null) {
    return `LIMIT ${binder.bind(Number(offset))}, ${binder.bind(Number(limit))}`;
  }
  if (limit !== null) {
    return `LIMIT ${binder.bind(Number(limit))}`;
  }
  if (offset !== null && onOffsetOnly) {
    onOffsetOnly();
  }
  return '';
};

/**
 * Case-insensitive "contains" filter. As before, % and _ typed by the user act as LIKE wildcards.
 */
const likeFilter = (binder, attribute, value) =>
  `FILTER LIKE(${attribute}, CONCAT("%", ${binder.bind(String(value))}, "%"), true)`;

/** Equality (or other comparison) filter on a string value. */
const compareFilter = (binder, expression, operator, value) =>
  `FILTER ${expression} ${operator} ${binder.bind(String(value))}`;

/**
 * SORT clause. The field comes from a swagger enum; it is also checked to be a plain attribute
 * name, because attribute names cannot be bound. The direction must be ASC or DESC.
 */
const sortClause = (alias, sortBy, sort, defaultField, defaultDirection) => {
  const field = sortBy === null ? defaultField : sortBy.toLowerCase();
  const direction = sort === null ? defaultDirection : sort;
  if (!SORT_FIELD.test(field)) {
    throw new Error(`Invalid sort_by: ${sortBy}`);
  }
  if (!SORT_DIRECTIONS.includes(direction)) {
    throw new Error(`Invalid sort: ${sort}`);
  }
  return `SORT ${alias}.${field} ${direction}`;
};

module.exports = { createBinder, limitClause, likeFilter, compareFilter, sortClause };

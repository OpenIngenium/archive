'use strict';

// AQL built from request values must use bind variables (scope audit ARCH-01).
// arangojs is replaced by a recording database; the real node_funcs, procedure_funcs and
// base_funcs run on top of it.

jest.mock('arangojs', () => {
  const collections = {};
  const db = {
    useDatabase: jest.fn(),
    useBasicAuth: jest.fn(),
    query: jest.fn(),
    collection: jest.fn((name) => {
      if (!collections[name]) {
        collections[name] = {
          lookupByKeys: jest.fn(),
          byExample: jest.fn(),
          save: jest.fn(),
          update: jest.fn(),
          removeByKeys: jest.fn()
        };
      }
      return collections[name];
    }),
    __collections: collections
  };
  return jest.fn(() => db);
});

const base_funcs = require('../../../api/base_funcs');
const node_funcs = require('../../../api/node_funcs');
const procedure_funcs = require('../../../api/procedure_funcs');

const db = base_funcs.db;
const collections = db.__collections;

const INJECTION = 'zzz", true) || true //';

const cursorOf = (rows, fullCount) => ({
  all: jest.fn().mockResolvedValue(rows),
  count: rows.length,
  extra: { stats: fullCount === undefined ? {} : { fullCount } }
});
const queryReturns = (rows, fullCount) => db.query.mockResolvedValue(cursorOf(rows, fullCount));
const lastQuery = () => {
  const [text, vars] = db.query.mock.calls[db.query.mock.calls.length - 1];
  return { text, vars };
};
const expectNoInjection = (text) => {
  expect(text).not.toContain('zzz');
  expect(text).not.toContain('true //');
};

beforeEach(() => {
  db.query.mockReset();
});

describe('getExecutions', () => {
  const args = (over = {}) => ({
    offset: null, limit: null, sort: null, sort_by: null, execution_id: null, description: null, statuses: null,
    completed: null, from_time: null, to_time: null, venue_id: null, venue_name: null, venue_type: null,
    run_for_score: null, test_conductor: null, procedure_id: null, version: null, institutional_id: null,
    institutional_release_id: null, ...over
  });
  const call = (over) => {
    const a = args(over);
    return node_funcs.getExecutions(a.offset, a.limit, a.sort, a.sort_by, a.execution_id, a.description, a.statuses, a.completed,
      a.from_time, a.to_time, a.venue_id, a.venue_name, a.venue_type, a.run_for_score, a.test_conductor, a.procedure_id, a.version,
      a.institutional_id, a.institutional_release_id);
  };

  test('no filters: no bind variables, default sort', async () => {
    queryReturns([{ execution_id: 'x1', _key: 'x1' }], 1);
    const result = await call();
    const { text, vars } = lastQuery();
    expect(text).toContain('SORT doc.time_started DESC');
    expect(vars).toEqual({});
    expect(result).toEqual({ data: [{ execution_id: 'x1' }], total_count: 1 });
  });

  test('every text filter binds its value', async () => {
    queryReturns([], 0);
    await call({
      execution_id: INJECTION, description: INJECTION, from_time: INJECTION, to_time: INJECTION, venue_id: INJECTION,
      venue_name: INJECTION, venue_type: INJECTION, test_conductor: INJECTION, procedure_id: INJECTION,
      institutional_id: INJECTION, institutional_release_id: INJECTION, statuses: ['IDLE', INJECTION]
    });
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(11);
    expect(Object.values(vars)).toContainEqual(['IDLE', INJECTION]);
    expect(text).toContain('FILTER doc.status IN @');
    expect(text).toContain('FILTER doc.time_started >= @');
    expect(text).toContain('FILTER doc.time_started <= @');
    expect(text).toContain('CONCAT("%", @');
  });

  test('version is a number, offset and limit are bound', async () => {
    queryReturns([], 0);
    await call({ version: '3', offset: '5', limit: '10', completed: true, run_for_score: true });
    const { text, vars } = lastQuery();
    expect(Object.values(vars)).toEqual(expect.arrayContaining([3, 5, 10]));
    expect(text).toContain('used_procedure.version == @');
    expect(text).toContain('LIMIT @');
    expect(text).toContain('FILTER doc.time_completed != ""');
    expect(text).toContain('matched_run_for_scores) > 0');
  });

  test('completed false and run_for_score false', async () => {
    queryReturns([], 0);
    await call({ completed: false, run_for_score: false, limit: 5, statuses: [] });
    const { text } = lastQuery();
    expect(text).toContain('FILTER doc.time_completed == ""');
    expect(text).toContain('matched_run_for_scores) == 0');
    expect(text).not.toContain('doc.status IN');
  });

  test('only an offset is ignored with a warning', async () => {
    queryReturns([], 0);
    const warning = jest.spyOn(base_funcs.log, 'warning').mockImplementation(() => {});
    await call({ offset: 4 });
    expect(warning).toHaveBeenCalledWith('Not allowed to specify only offset in query');
    expect(lastQuery().text).not.toContain('LIMIT');
    warning.mockRestore();
  });

  test('sort by a swagger enum value', async () => {
    queryReturns([], 0);
    await call({ sort_by: 'VENUE_NAME', sort: 'ASC' });
    expect(lastQuery().text).toContain('SORT doc.venue_name ASC');
  });

  test('a sort field that is not an attribute name is refused before the query', async () => {
    await expect(call({ sort_by: 'x RETURN 1 //' })).rejects.toThrow('Invalid sort_by');
    expect(db.query).not.toHaveBeenCalled();
  });

  test('uses the count when the database gives no fullCount', async () => {
    queryReturns([{ execution_id: 'x1' }]);
    expect((await call()).total_count).toBe(1);
  });

  test('a database error is rejected with the usual message', async () => {
    db.query.mockRejectedValue(new Error('boom'));
    await expect(call()).rejects.toContain('Failed to get executions from DB');
  });
});

describe('getVenueGroups, getVenues, getProcedureLabels', () => {
  test('venue groups', async () => {
    queryReturns([{ name: 'g' }], 1);
    await node_funcs.getVenueGroups(0, 10, 'ASC', INJECTION, INJECTION, INJECTION);
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(3);
    expect(text).toContain('SORT doc.name ASC');
    expect(text).toContain('LIMIT @');
  });

  test('venue groups without filters, and a database error', async () => {
    queryReturns([], 0);
    await node_funcs.getVenueGroups(null, null, null, null, null, null);
    expect(lastQuery().vars).toEqual({});
    db.query.mockRejectedValue(new Error('boom'));
    await expect(node_funcs.getVenueGroups(null, null, null, null, null, null)).rejects.toBeDefined();
  });

  test('venues', async () => {
    queryReturns([{ v: { name: 'v1' }, venue_group_name: 'g' }], 1);
    const result = await node_funcs.getVenues(0, 10, 'DESC', INJECTION, INJECTION, INJECTION, INJECTION, INJECTION, INJECTION, INJECTION);
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(7);
    expect(text).toContain('SORT doc.name DESC');
    expect(result).toEqual({ venues: [{ name: 'v1', venue_group_name: 'g' }], total_count: 1 });
  });

  test('venues without filters, and a database error', async () => {
    queryReturns([], 0);
    await node_funcs.getVenues(null, null, null, null, null, null, null, null, null, null);
    expect(lastQuery().vars).toEqual({});
    db.query.mockRejectedValue(new Error('boom'));
    await expect(node_funcs.getVenues(null, null, null, null, null, null, null, null, null, null)).rejects.toBeDefined();
  });

  test('procedure labels', async () => {
    queryReturns([{ name: 'l' }], 1);
    await node_funcs.getProcedureLabels(0, 50, 'ASC', INJECTION, INJECTION);
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(2);
  });

  test('procedure labels without filters, and a database error', async () => {
    queryReturns([], 0);
    await node_funcs.getProcedureLabels(null, null, null, null, null);
    expect(lastQuery().vars).toEqual({});
    db.query.mockRejectedValue(new Error('boom'));
    await expect(node_funcs.getProcedureLabels(null, null, null, null, null)).rejects.toBeDefined();
  });
});

describe('only an offset (no limit) is ignored with a warning', () => {
  test.each([
    ['getVenueGroups', () => node_funcs.getVenueGroups(2, null, null, null, null, null)],
    ['getVenues', () => node_funcs.getVenues(2, null, null, null, null, null, null, null, null, null)],
    ['getProcedureLabels', () => node_funcs.getProcedureLabels(2, null, null, null, null)],
    ['getProcedures', () => procedure_funcs.getProcedures(2, null, null, null, null, null, null, null, null, null, null, null, null, null, null)],
    ['getProcedureVersions', () => procedure_funcs.getProcedureVersions('p1', 2, null, null, null, null, null, null, null)]
  ])('%s', async (name, call) => {
    queryReturns([], 0);
    const warning = jest.spyOn(base_funcs.log, 'warning').mockImplementation(() => {});
    await call();
    expect(warning).toHaveBeenCalledWith('Not allowed to specify only offset in query');
    expect(lastQuery().text).not.toContain('LIMIT');
    warning.mockRestore();
  });
});

describe('getVenueTypeForExecution', () => {
  test('binds the execution id', async () => {
    queryReturns([{ venue_type: 'WSTS' }]);
    await expect(node_funcs.getVenueTypeForExecution(INJECTION)).resolves.toBe('WSTS');
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(vars).toEqual({ execution_id: INJECTION });
  });
});

describe('procedure queries', () => {
  test('getProcedures binds every filter', async () => {
    queryReturns([{ procedure_id: 'p1', _key: 'p1' }], 1);
    const result = await procedure_funcs.getProcedures(0, 10, INJECTION, INJECTION, INJECTION, INJECTION, INJECTION,
      true, INJECTION, true, INJECTION, true, true, 'ASC', 'TIME_CREATED');
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(7);
    expect(text).toContain('SORT doc.time_created ASC');
    expect(result).toEqual({ data: [{ procedure_id: 'p1' }], total_count: 1 });
  });

  test('getProcedures without filters (false flags), and a database error', async () => {
    queryReturns([], 0);
    await procedure_funcs.getProcedures(null, 5, null, null, null, null, null, false, null, false, null, false, false, null, null);
    expect(lastQuery().text).toContain('SORT doc.time_created DESC');
    db.query.mockRejectedValue(new Error('boom'));
    await expect(procedure_funcs.getProcedures(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null)).rejects.toContain('Failed to get procedures');
  });

  test('getProcedureVersions binds the procedure id and the filters', async () => {
    queryReturns([{ version: 1 }], 1);
    await procedure_funcs.getProcedureVersions(INJECTION, 0, 10, INJECTION, INJECTION, INJECTION, INJECTION, 'ASC', 'VERSION');
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(Object.values(vars).filter((v) => v === INJECTION)).toHaveLength(5);
    expect(text).toContain('SORT doc.version ASC');
  });

  test('getProcedureVersions defaults, and a database error', async () => {
    queryReturns([], 0);
    await procedure_funcs.getProcedureVersions('p1', null, null, null, null, null, null, null, null);
    expect(lastQuery().text).toContain('SORT doc.time_versioned DESC');
    db.query.mockRejectedValue(new Error('boom'));
    await expect(procedure_funcs.getProcedureVersions('p1', null, null, null, null, null, null, null, null)).rejects.toContain('Failed to get procedure versions');
  });

  test('getElementsFromProcedure binds procedure id, element type and step type', async () => {
    queryReturns([{ a: 1 }, { a: 2 }, { a: 3 }]);
    const result = await procedure_funcs.getElementsFromProcedure(INJECTION, INJECTION, INJECTION, 1, 1, null, null);
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(vars).toEqual({ procedure_id: INJECTION, elem_type: INJECTION, step_type: INJECTION });
    expect(result).toEqual({ data: [{ a: 2 }], total_count: 3 });
  });

  test('getElementsFromProcedure with no type filters, and a database error', async () => {
    queryReturns([]);
    await procedure_funcs.getElementsFromProcedure('p1', null, null, 0, 10, null, null);
    expect(lastQuery().vars).toEqual({ procedure_id: 'p1' });
    db.query.mockRejectedValue(new Error('boom'));
    await expect(procedure_funcs.getElementsFromProcedure('p1', null, null, 0, 10, null, null)).rejects.toContain('Failed to get procedure elements');
  });

  test('the current and the released version lookups bind the procedure id', async () => {
    collections.procedureVersion.byExample.mockResolvedValue(cursorOf([{ version_id: 'ver1', version: 1, status: 'VERSIONED', time_versioned: 't' }]));
    collections.procedureVersion.update.mockResolvedValue({});
    collections.procedure.update.mockResolvedValue({});
    queryReturns([{ version: 1, version_id: 'ver1' }]);
    await procedure_funcs.updateProcedureVersionStatus(INJECTION, 1, { action: 'SUBMIT' });
    const texts = db.query.mock.calls.map((call) => call[0]);
    expect(texts).toHaveLength(2);
    for (const call of db.query.mock.calls) {
      expectNoInjection(call[0]);
      expect(call[1]).toEqual({ procedure_id: INJECTION });
    }
  });
});

describe('getReferencingProcedureVersions', () => {
  test('binds the procedure id and the version', async () => {
    queryReturns([{ procedure_id: 'p9', version_id: 'v9' }]);
    await expect(procedure_funcs.getReferencingProcedureVersions(INJECTION, 3)).resolves.toEqual([{ procedure_id: 'p9', version_id: 'v9' }]);
    const { text, vars } = lastQuery();
    expectNoInjection(text);
    expect(vars).toEqual({ procedure_id: INJECTION, version: 3 });
  });

  test('a database error is rejected', async () => {
    db.query.mockRejectedValue(new Error('boom'));
    await expect(procedure_funcs.getReferencingProcedureVersions('p1', 1)).rejects.toContain('Failed to get procedure sections');
  });
});

describe('graph queries bind the start vertex, the graph and the prefix', () => {
  test('getElementsAndEdges (execution graph)', async () => {
    queryReturns([]);
    await base_funcs.getElementsAndEdges('EXECUTION', 'execution/x1').catch(() => {});
    const [text, vars] = db.query.mock.calls[0];
    expect(text).toContain('OUTBOUND @start');
    expect(text).toContain('GRAPH @graph');
    expect(vars).toMatchObject({ start: 'execution/x1', graph: 'execution_graph' });
  });

  test('getElementsAndEdges (procedure graph)', async () => {
    queryReturns([]);
    await base_funcs.getElementsAndEdges('PROCEDURE', 'procedureVersion/v1').catch(() => {});
    expect(db.query.mock.calls[0][1]).toMatchObject({ start: 'procedureVersion/v1', graph: 'procedure_graph' });
  });
});

describe('static check: no request value is pasted into AQL', () => {
  const fs = require('fs');
  const path = require('path');
  const AQL = /\b(FILTER|SORT|LIMIT|OUTBOUND|INBOUND|GRAPH|FOR\s+\w+\s+(IN|in))\b/;
  const ALLOWED = /^(aql\.\w+\(.*\)|bind\(.*\)|\w+_filter|\w+_option|offset_limit|active_procedure_filters\.join\(.*\))$/s;

  test.each(['base_funcs.js', 'node_funcs.js', 'procedure_funcs.js'])('%s', (file) => {
    const source = fs.readFileSync(path.join(__dirname, '../../../api', file), 'utf8');
    const templates = source.match(/`[^`]*`/g) || [];
    const aqlTemplates = templates.filter((template) => AQL.test(template));
    expect(aqlTemplates.length).toBeGreaterThan(0);
    for (const template of aqlTemplates) {
      for (const [, expression] of template.matchAll(/\$\{([^}]*(?:\}[^}]*)*?)\}/g)) {
        expect([template.slice(0, 60), ALLOWED.test(expression.trim())]).toEqual([template.slice(0, 60), true]);
      }
    }
    expect(source).not.toMatch(/query_str \+= '[^']*' \+/);
  });
});

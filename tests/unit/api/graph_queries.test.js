'use strict';

// Every graph traversal passes the start vertex, the graph and the run-record prefix as bind
// variables (scope audit ARCH-01). Each function is driven just far enough to issue its query;
// the recording database then refuses it, and the test reads the bind variables of the call.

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

const element = {
  _id: 'element/e1', _key: 'e1', elem_id: 'e1', elem_type: 'STEP', execution_id: 'x1', procedure_id: 'p1', version_id: 'v1', version: 1,
  status: 'IDLE', procedure_modification_status: 'MODIFIED', run_for_score: true, conversations: [], parent_id: 'p0'
};
const edge = { _from: 'element/p0', _to: 'element/e1', _id: 'stepOrder/1', _key: '1', idx: 0 };

beforeEach(() => {
  for (const collection of Object.values(db.__collections)) {
    collection.lookupByKeys.mockReset().mockResolvedValue([element]);
    collection.byExample.mockReset().mockResolvedValue({ all: jest.fn().mockResolvedValue([{ ...element, ...edge }]) });
  }
  db.query.mockReset().mockRejectedValue(new Error('stop here'));
});

const reachesTheQuery = async (name, start) => {
  const result = await Promise.resolve().then(start).catch(() => null);
  expect(result === null || result !== undefined).toBe(true);
  const calls = db.query.mock.calls;
  expect([name, calls.length > 0]).toEqual([name, true]);
  for (const [text, vars] of calls) {
    expect(text).toContain('@start');
    expect(text).toContain('GRAPH @graph');
    expect(Object.keys(vars)).toEqual(expect.arrayContaining(['start', 'graph']));
    expect(text).not.toContain("'${");
  }
  return calls[0][1];
};

describe('node_funcs', () => {
  test('deleteExecution', async () => {
    expect(await reachesTheQuery('deleteExecution', () => node_funcs.deleteExecution('x1'))).toEqual({ start: 'execution/x1', graph: 'execution_graph' });
  });

  test('modifyElement', async () => {
    expect(await reachesTheQuery('modifyElement', () => node_funcs.modifyElement('x1', 'e1'))).toMatchObject({ start: 'execution/x1', graph: 'execution_graph' });
  });

  test('discardElements', async () => {
    expect(await reachesTheQuery('discardElements', () => node_funcs.discardElements('x1', ['e1']))).toMatchObject({ graph: 'execution_graph' });
  });
});

describe('procedure_funcs', () => {
  test('deleteProcedure', async () => {
    expect(await reachesTheQuery('deleteProcedure', () => procedure_funcs.deleteProcedure('p1'))).toEqual({ start: 'procedure/p1', graph: 'procedure_graph' });
  });

  test('deleteProcedureVersion', async () => {
    expect(await reachesTheQuery('deleteProcedureVersion', () => procedure_funcs.deleteProcedureVersion('p1', 1))).toMatchObject({ graph: 'procedure_graph' });
  });

  test('createProcedureVersion looks up the latest version with a bound procedure id', async () => {
    db.query.mockReset().mockRejectedValue(new Error('stop here'));
    await procedure_funcs.createProcedureVersion({ procedure_id: 'p"1' }, { version_description: 'd' }, {}).catch(() => {});
    expect(db.query.mock.calls[0][1]).toEqual({ procedure_id: 'p"1' });
    expect(db.query.mock.calls[0][0]).toContain('@procedure_id');
  });
});

describe('base_funcs', () => {
  test.each([
    ['getVerticesEdges', () => base_funcs.getVerticesEdges('EXECUTION', 'execution/x1')],
    ['getStructure (full)', () => base_funcs.getStructure('EXECUTION', 'execution/x1', false)],
    ['getConversationStatuses', () => base_funcs.getConversationStatuses('EXECUTION', 'execution/x1')],
    ['getParentElements', () => base_funcs.getParentElements('EXECUTION', 'execution/x1')],
    ['getStepStatuses', () => base_funcs.getStepStatuses('execution/x1')],
    ['getElementIds', () => base_funcs.getElementIds('EXECUTION', 'execution/x1')],
    ['moveElement (builds the element tree)', () => base_funcs.moveElement('EXECUTION', 'x1', ['e1'], '-1', 'CHILD')],
    ['copyElement (builds the element tree)', () => base_funcs.copyElement('EXECUTION', 'EXECUTION', 'x1', ['e1'], 'x1', '-1', 'CHILD')],
    ['deleteElement', () => base_funcs.deleteElement('EXECUTION', 'e1', false)],
    ['addElement', () => base_funcs.addElement('EXECUTION', 'x1', { elem_type: 'STEP', title: 't' }, 'e1', 'SIBLING')],
  ])('%s', async (name, start) => {
    const vars = await reachesTheQuery(name, start);
    expect(vars.graph).toBe('execution_graph');
  });

  test('getStructure (simple) also binds the run record prefix', async () => {
    const vars = await reachesTheQuery('getStructure (simple)', () => base_funcs.getStructure('EXECUTION', 'execution/x1', true));
    expect(vars).toEqual({ start: 'execution/x1', graph: 'execution_graph', prefix: 'runRecord/' });
  });

  test('the procedure graph is used for procedure roots', async () => {
    const vars = await reachesTheQuery('getVerticesEdges (procedure)', () => base_funcs.getVerticesEdges('PROCEDURE', 'procedureVersion/v1'));
    expect(vars).toEqual({ start: 'procedureVersion/v1', graph: 'procedure_graph' });
  });
});

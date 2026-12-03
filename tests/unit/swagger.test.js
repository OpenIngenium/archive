'use strict';

// Walks api/swagger.yaml for the scope and query-safety checks of the archive round.

const fs = require('fs');
const path = require('path');
const jsyaml = require('js-yaml');

const spec = jsyaml.load(fs.readFileSync(path.join(__dirname, '../../api/swagger.yaml'), 'utf8'));
const GLOBAL_SCOPES = spec.security[0].UserSecurity;
const EXECUTE = ['execute:wsts', 'execute:testbed', 'execute:sit', 'execute:other'];

const resolve = (item) => (item && item.$ref ? spec.parameters[item.$ref.split('/').pop()] : item);
const operations = [];
for (const [p, ops] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(ops)) {
    if (op && op.operationId) {
      const params = (op.parameters || []).map(resolve);
      operations.push({ path: p, method, id: op.operationId, op, params });
    }
  }
}
const byId = Object.fromEntries(operations.map((o) => [o.id, o]));
const scopesOf = (o) => (o.op.security ? o.op.security[0].UserSecurity : GLOBAL_SCOPES);

test('the spec still has 166 operations', () => {
  expect(operations).toHaveLength(166);
});

describe('scopes', () => {
  test('logging is admin only', () => {
    expect(scopesOf(byId.get_logging)).toEqual(['admin']);
    expect(scopesOf(byId.update_logging)).toEqual(['admin']);
  });

  test('execution delete names the execute scopes, as in core and the UI abilities', () => {
    expect(scopesOf(byId.delete_execution)).toEqual(['admin', ...EXECUTE]);
  });

  test('boundary_elem names the execute scopes instead of relying on the default', () => {
    expect(byId.set_boundary_element.op.security).toBeDefined();
    expect(scopesOf(byId.set_boundary_element)).toEqual(EXECUTE);
  });

  test('set_venue_status still allows the execute scopes (core marks a venue IN_USE)', () => {
    expect(scopesOf(byId.set_venue_status)).toEqual(['admin', ...EXECUTE]);
  });

  test('only health is open', () => {
    const open = operations.filter((o) => o.op.security && o.op.security[0].UserSecurity.length === 0).map((o) => o.id);
    expect(open).toEqual(['health_get']);
  });
});

describe('filters and paging are safe to bind (ARCH-01)', () => {
  test('every sort_by is an enum of plain upper-case names; sort is ASC or DESC', () => {
    const sortBys = operations.flatMap((o) => o.params).filter((param) => param.name === 'sort_by');
    expect(sortBys.length).toBeGreaterThanOrEqual(3);
    for (const param of sortBys) {
      expect(param.enum.length).toBeGreaterThan(0);
      for (const value of param.enum) {
        expect(value).toMatch(/^[A-Z_]+$/);
      }
    }
    expect(spec.parameters.sort.enum).toEqual(['ASC', 'DESC']);
  });

  test('offset and limit are integers', () => {
    expect(spec.parameters.limit.type).toBe('integer');
    expect(spec.parameters.offset.type).toBe('integer');
  });
});

describe('request bodies match core_server (strict) and accept what core sends', () => {
  const http = require('http');
  const express = require('express');
  const bodyParser = require('body-parser');
  const swaggerTools = require('swagger-tools');

  let server;
  let port;

  beforeAll((done) => {
    swaggerTools.initializeMiddleware(JSON.parse(JSON.stringify(spec)), (middleware) => {
      const app = express();
      app.use(bodyParser.json());
      app.use(middleware.swaggerMetadata());
      app.use(middleware.swaggerValidator());
      app.use((req, res) => res.status(204).end());
      app.use((err, req, res, next) => res.status(400).json({ message: err.message }));
      server = app.listen(0, () => {
        port = server.address().port;
        done();
      });
    });
  });

  afterAll((done) => {
    server.close(() => done());
  });

  const send = (method, url, body) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ port, method, path: `/api/v5${url}`, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(data);
  });

  const COMMENTS = '/executions/x1/elements/e1/conversations/c1/comments';
  const CASES = [
    ['create execution with only a venue (the UI)', 'POST', '/executions', { venue_id: 'v1' }, 204],
    ['create execution as core sends it for a called procedure', 'POST', '/executions', {
      venue_id: 'v1', test_conductors: ['amy'], mode: 'AUTO', delay: 2, pause_conditions: { on_fail: true }, flight_dictionary_version: '1', sse_dictionary_version: '2',
      participants: ['bob'], redline_approvers: ['cy'], parent_execution_id: 'x0', parent_procedure_section_id: 'p0', description: 'Started by x0'
    }, 204],
    ['create execution without a venue', 'POST', '/executions', { mode: 'AUTO' }, 400],
    ['create execution that sets its own status', 'POST', '/executions', { venue_id: 'v1', status: 'CLOSED' }, 400],
    ['update execution as the UI does', 'PATCH', '/executions/x1', { description: 'd', mode: 'AUTO', delay: 1, participants: ['bob'] }, 204],
    ['update execution as the execution service does', 'PATCH', '/executions/x1', { status: 'RUNNING', current_step_id: 's1' }, 204],
    ['update execution as core resumes it', 'PATCH', '/executions/x1', { test_conductors: ['amy'], venue_id: 'v1', venue_name: 'n' }, 204],
    ['update execution with a complete status', 'PATCH', '/executions/x1', { status: 'CLOSED' }, 400],
    ['update execution with transitions', 'PATCH', '/executions/x1', { transitions: [] }, 400],
    ['venue status from the Admin page', 'PATCH', '/venues/v1/status', { status: 'DOWN' }, 204],
    ['venue in use as core sets it', 'PATCH', '/venues/v1/status', { status: 'IN_USE', started_on: 't', test_conductor: 'amy', execution_id: 'x1' }, 204],
    ['venue released as core sets it', 'PATCH', '/venues/v1/status', { status: 'AVAILABLE', execution_id: '', test_conductor: '', started_on: '' }, 204],
    ['venue status with an unknown field', 'PATCH', '/venues/v1/status', { status: 'DOWN', locked: true }, 400],
    ['label with name and description', 'POST', '/procedures/labels', { name: 'n', description: 'd' }, 204],
    ['label without a description', 'POST', '/procedures/labels', { name: 'n' }, 400],
    ['procedure with a blank type', 'POST', '/procedures', { title: 't', procedure_type: '' }, 204],
    ['procedure update as the UI does', 'PATCH', '/procedures/p1', { title: 't', author: 'a', hazardous: true, procedure_type: 'SOP', labels: [] }, 204],
    ['procedure update with obsolete', 'PATCH', '/procedures/p1', { obsolete: true }, 400],
    ['version create as core sends it', 'POST', '/procedures/p1/versions', { version_description: 'd', version_author: 'amy' }, 204],
    ['version update as the UI does', 'PATCH', '/procedures/p1/versions/1', { version_description: 'd', institutional_release_id: 'r' }, 204],
    ['version update with an author', 'PATCH', '/procedures/p1/versions/1', { version_author: 'amy' }, 400],
    ['comment with content', 'POST', COMMENTS, { content: 'hi' }, 204],
    ['comment that names its author', 'POST', COMMENTS, { content: 'hi', user_name: 'eve' }, 400],
    ['comment edit with content', 'PATCH', `${COMMENTS}/m1`, { content: 'hi' }, 204],
    ['conversation with type and status', 'POST', '/executions/x1/elements/e1/conversations', { type: 'COMMENT', status: 'UNRESOLVED' }, 204],
    ['conversation with comments inside', 'POST', '/executions/x1/elements/e1/conversations', { type: 'COMMENT', comments: [] }, 400],
    ['procedure conversation with type and status', 'POST', '/procedures/p1/versions/1/elements/e1/conversations', { type: 'COMMENT', status: 'RESOLVED' }, 204]
  ];

  test.each(CASES)('%s', async (name, method, url, body, expected) => {
    expect(await send(method, url, body)).toBe(expected);
  });
});

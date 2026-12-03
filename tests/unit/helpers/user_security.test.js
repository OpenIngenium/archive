'use strict';

jest.mock('jsonwebtoken');

const jwt = require('jsonwebtoken');
const { scopeNames, createUserSecurity } = require('../../../api/helpers/user_security');

describe('scopeNames', () => {
  test('objects, plain strings, and nothing', () => {
    expect(scopeNames([{ scope: 'basic', venue_group_id: '' }, 'admin'])).toEqual(['basic', 'admin']);
    expect(scopeNames(undefined)).toEqual([]);
    expect(scopeNames('basic')).toEqual([]);
  });

  test('a null entry is kept as is', () => {
    expect(scopeNames([null])).toEqual([null]);
  });
});

describe('UserSecurity handler', () => {
  const handler = createUserSecurity('pem');
  const makeReq = (headers) => {
    const res = { status: jest.fn(() => res), json: jest.fn(() => res), end: jest.fn(() => res) };
    return { headers, res };
  };

  test('an empty scope list means no token is checked (health)', () => {
    const cb = jest.fn();
    handler(makeReq({}), {}, [], cb);
    expect(cb).toHaveBeenCalledWith(null);
  });

  test('no token gives 401', () => {
    const req = makeReq({});
    const cb = jest.fn();
    handler(req, {}, ['basic'], cb);
    expect(req.res.status).toHaveBeenCalledWith(401);
    expect(cb).not.toHaveBeenCalled();
  });

  test('a header that is not a bearer token gives 401', () => {
    const req = makeReq({ Authorization: 'Basic abc' });
    handler(req, {}, ['basic'], jest.fn());
    expect(req.res.status).toHaveBeenCalledWith(401);
  });

  test('a token that does not verify gives a 403 error', () => {
    jwt.verify.mockImplementation(() => { throw new Error('bad'); });
    const cb = jest.fn();
    handler(makeReq({ authorization: 'Bearer t' }), {}, ['basic'], cb);
    expect(cb.mock.calls[0][0].statusCode).toBe(403);
  });

  test('a token with a required scope passes and is kept in req.jwt', () => {
    jwt.verify.mockReturnValue({ username: 'amy', scopes: [{ scope: 'basic' }] });
    const req = makeReq({ authorization: 'Bearer t' });
    const cb = jest.fn();
    handler(req, {}, ['basic', 'admin'], cb);
    expect(cb).toHaveBeenCalledWith(null);
    expect(req.jwt.username).toBe('amy');
    expect(jwt.verify).toHaveBeenCalledWith('t', 'pem', { algorithms: ['RS256'] });
  });

  test('a token without a required scope gives 403', () => {
    jwt.verify.mockReturnValue({ username: 'amy', scopes: [{ scope: 'basic' }] });
    const req = makeReq({ authorization: 'Bearer t' });
    handler(req, {}, ['admin'], jest.fn());
    expect(req.res.status).toHaveBeenCalledWith(403);
  });

  test('a token without a scopes claim gives 403 instead of crashing', () => {
    jwt.verify.mockReturnValue({ username: 'amy' });
    const req = makeReq({ authorization: 'Bearer t' });
    handler(req, {}, ['basic'], jest.fn());
    expect(req.res.status).toHaveBeenCalledWith(403);
  });
});

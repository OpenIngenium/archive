'use strict';

const jwt = require('jsonwebtoken');
const _ = require('lodash');

/**
 * Names of the scopes in a token's scopes claim. Scopes may be
 * { scope, venue_group_id } objects (auth-service) or plain strings (ingenium-lib).
 * A missing or non-array claim gives no scopes.
 */
function scopeNames(scopes) {
  if (!Array.isArray(scopes)) {
    return [];
  }
  return scopes.map(scope => (scope && typeof scope === 'object' && scope.hasOwnProperty('scope')) ? scope.scope : scope);
}

/**
 * swagger-tools security handler for the UserSecurity definition.
 * The operation's required scopes come from swagger.yaml (operation-level
 * `security`, or the global default). The decoded token is kept in req.jwt
 * for the rule guard.
 */
function createUserSecurity(public_pem) {
  return function UserSecurity(req, security_defs, required_scopes, cb) {
    // if the scope is explicitly specified as an empty list, do not check the token (e.g., 'health' end point)
    if (Array.isArray(required_scopes) && (required_scopes.length == 0)) {
      return cb(null);
    }

    let key = '';
    const authorization_header = req.headers['authorization'] || req.headers['Authorization'] || '';
    if (authorization_header.toLowerCase().startsWith('bearer ')) {
      key = authorization_header.substring(7);
    }

    if (!key) {
      req.res.status(401).json({'message': 'api key was not provided'});
      return req.res.end();
    }

    let decoded = '';
    try {
      decoded = jwt.verify(key, public_pem, {
        algorithms: ['RS256']
      });
    } catch (e) {
      const err = new Error('access denied: ' + e.toString());
      err.statusCode = 403;
      return cb(err);
    }

    req.jwt = decoded;

    if (_.intersection(scopeNames(decoded['scopes']), required_scopes).length > 0) {
      return cb(null);
    }
    req.res.status(403).json({'message': 'user does not have the permission'});
    return req.res.end();
  };
}

module.exports.scopeNames = scopeNames;
module.exports.createUserSecurity = createUserSecurity;

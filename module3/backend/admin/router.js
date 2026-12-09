'use strict';

const express = require('express');
const { ApiError, invalid } = require('../api/validation');
const { verifyObservation, reviewReadiness } = require('./evidence');
const { groups, statuses } = require('./repository');
const { roles } = require('./governance');

const adminRoles = ['CURATOR', 'REVIEWER', 'PUBLISHER'];
const error = (status, code, message) => new ApiError(status, code, message);
const bearer = request => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.get('authorization') ?? '')?.[1];
const json = express.json({ limit: '4kb', strict: true, inflate: false });

function inputs(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    invalid('The request contains unsupported fields.');
  }
  return value;
}

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) invalid('Invalid text input.');
  return value;
}

function id(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n) invalid('Invalid record identifier.');
  return value;
}

function number(value, fallback, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value) || Number(value) > max) invalid('Invalid pagination input.');
  return Number(value);
}

function page(query, filters = []) {
  inputs(query, ['limit','offset', ...filters]);
  const limit = number(query.limit, 20, 50);
  if (!limit) invalid('Limit must be at least one.');
  return { limit, offset: number(query.offset, 0, 10000) };
}

function jsonOnly(request, _response, next) {
  if (!request.is('application/json')) return next(error(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json.'));
  return next();
}

function requireRole(actor, allowed) {
  if (!actor.roles.some(role => allowed.includes(role))) throw error(403, 'ROLE_REQUIRED', 'This operation requires an authorized administrator role.');
}

function requireRecord(record) {
  if (!record) throw error(404, 'RECORD_NOT_FOUND', 'The requested record was not found.');
  return record;
}

const actorView = ({ displayName, roles }) => ({ displayName, roles });

function sanitizedFacts(value) {
  if (Array.isArray(value)) return value.map(sanitizedFacts);
  if (typeof value === 'string' && /(?:file:\/\/|[A-Z]:\\|\\\\[^\\]|windows:S-1-)/i.test(value)) return null;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/(?:local_file|file_path|^path$|credential|receipt|password|auth_subject)/i.test(key))
    .map(([key, item]) => [key, sanitizedFacts(item)]));
}

const observationSummary = ({ id, observationKey, kind, title, expectedEvidence, observedAt, recordedAt, effectiveFrom, effectiveTo }) =>
  ({ id, observationKey, kind, category: Object.keys(groups).find(group => groups[group].includes(kind)) ?? null, title,
    expectedEvidence, observedAt, recordedAt, effectiveFrom, effectiveTo });

function evidenceSummary(link) {
  return { position: link.position, type: link.snapshotId === null ? 'private_course_form' : 'retained_public_snapshot',
    sha256: link.sha256, fieldPaths: link.fieldPaths, locator: sanitizedFacts(link.locator),
    snapshot: link.snapshotId === null ? null : { id: link.snapshotId, sourceId: link.sourceId, sourceUrl: link.sourceUrl,
      collectedAt: link.collectedAt, title: link.sourceTitle, sourceReviewStatus: link.sourceReviewStatus } };
}

function createAdminRouter({ repository, auth, resolveAdministrator, readArtifact, verifySource, persistVerification, governance } = {}) {
  if (auth && resolveAdministrator) throw new TypeError('Configure one Module 3 administrator identity provider');
  const router = express.Router();
  let verifying = false;
  router.post('/login', jsonOnly, json, async (request, response) => {
    if (!auth) throw error(503, 'ADMIN_LOGIN_DISABLED', 'Local administrator login has not been configured.');
    const { password } = inputs(request.body, ['password']);
    if (typeof password !== 'string' || password.length < 1 || Buffer.byteLength(password) > 512) invalid('Invalid login input.');
    const result = await auth.login(password);
    if (result?.limited) throw error(429, 'LOGIN_LIMIT', 'Too many login attempts. Try again later.');
    if (!result) throw error(401, 'AUTHENTICATION_REQUIRED', 'Authentication failed.');
    return response.json({ token: result.token, expiresAt: result.expiresAt, administrator: actorView(result.actor) });
  });
  router.use(async (request, response, next) => {
    const token = bearer(request);
    const actor = resolveAdministrator ? await resolveAdministrator(request, response) : auth && token ? await auth.authenticate(token) : null;
    if (!actor) throw error(401, 'AUTHENTICATION_REQUIRED', 'An authenticated administrator session is required.');
    request.administrator = actor;
    return next();
  });
  router.post('/logout', (request, response) => {
    if (!auth) throw error(409, 'SHARED_SESSION_MANAGED_EXTERNALLY', 'End the session through the shared application.');
    auth.logout(bearer(request));
    response.sendStatus(204);
  });
  router.get('/me', (request, response) => response.json(actorView(request.administrator)));
  router.use((request, _response, next) => { requireRole(request.administrator, adminRoles); next(); });
  router.get('/dashboard', async (_request, response) => response.json(await repository.dashboard()));
  router.get('/sources', async (request, response) => {
    const query = request.query;
    const paging = page(query, ['reviewStatus','q']);
    if (query.reviewStatus !== undefined && !statuses.includes(query.reviewStatus)) invalid('Invalid source review status.');
    const q = query.q === undefined ? undefined : text(query.q, 100);
    return response.json(await repository.sources({ ...paging, q, reviewStatus: query.reviewStatus }));
  });
  router.get('/sources/:id', async (request, response) => response.json(requireRecord(await repository.source(id(request.params.id)))));
  router.get('/sources/:id/history', async (request, response) => {
    const sourceId = id(request.params.id);
    const paging = page(request.query, ['kind']);
    const kind = request.query.kind ?? 'checks';
    if (!['checks','snapshots','reviews'].includes(kind)) invalid('Invalid source history kind.');
    requireRecord(await repository.source(sourceId));
    return response.json(await repository.sourceHistory(sourceId, kind, paging));
  });
  router.post('/sources/:id/verify', jsonOnly, json, async (request, response) => {
    requireRole(request.administrator, ['CURATOR']);
    inputs(request.query, []);
    inputs(request.body, []);
    if (!verifySource) throw error(403, 'VERIFICATION_DISABLED', 'Source verification is disabled in this environment.');
    if (verifying) throw error(429, 'VERIFICATION_BUSY', 'A source verification is already running.');
    verifying = true;
    try {
      const verification = requireRecord(await verifySource(id(request.params.id)));
      const persisted = persistVerification ? await persistVerification(verification, request.administrator) : null;
      return response.json({ ...verification.result, persisted });
    } finally { verifying = false; }
  });
  router.get('/observations', async (request, response) => {
    const query = request.query;
    const paging = page(query, ['category','sourceId','sourceStatus','q']);
    if (query.category !== undefined && (typeof query.category !== 'string' || !Object.hasOwn(groups, query.category))) invalid('Invalid observation category.');
    if (query.sourceStatus !== undefined && !statuses.includes(query.sourceStatus)) invalid('Invalid source review status.');
    const q = query.q === undefined ? undefined : text(query.q, 100);
    const sourceId = query.sourceId === undefined ? undefined : id(query.sourceId);
    const result = await repository.observations({ ...paging, q, sourceId, sourceStatus: query.sourceStatus, category: query.category });
    return response.json({ ...result, items: result.items.map(observationSummary) });
  });
  router.get('/observations/:id', async (request, response) => {
    const observation = requireRecord(await repository.observation(id(request.params.id)));
    const fields = observation.payload.data;
    return response.json({ ...observationSummary(observation), classification: 'private_official_observation',
      facts: sanitizedFacts(fields.observation), limitations: sanitizedFacts(fields.limitations), context: sanitizedFacts(fields.reviewContext),
      observationTimeBasis: sanitizedFacts(fields.captureTimeBasis) ?? null });
  });
  router.get('/observations/:id/versions', async (request, response) => {
    const observation = requireRecord(await repository.observation(id(request.params.id)));
    const versions = await repository.versions(observation.observationKey, page(request.query));
    return response.json({ ...versions, items: versions.items.map(observationSummary) });
  });
  router.get('/observations/:id/evidence', async (request, response) => {
    const observationId = id(request.params.id);
    requireRecord(await repository.observation(observationId));
    return response.json({ items: (await repository.evidence(observationId)).slice(0,128).map(evidenceSummary) });
  });
  router.get('/observations/:id/readiness', async (request, response) => {
    const observation = requireRecord(await repository.observation(id(request.params.id)));
    const evidence = await repository.evidence(observation.id);
    const integrity = await verifyObservation(observation, evidence, readArtifact);
    return response.json({ integrity, readiness: reviewReadiness(integrity) });
  });
  router.get('/audit', async (request, response) => response.json(await repository.audit(page(request.query))));

  async function govern(operation, response) {
    if (!governance) throw error(403, 'GOVERNANCE_READ_ONLY', 'Governance writes are disabled in this environment.');
    try { await operation(); }
    catch (cause) {
      if (cause.code === 'ER_SIGNAL_EXCEPTION' || cause.code === 'ER_DUP_ENTRY' || cause.code === 'ER_NO_REFERENCED_ROW_2') {
        throw error(409, 'GOVERNANCE_CONFLICT', 'Governance requirements for this operation were not met.');
      }
      throw cause;
    }
    return response.sendStatus(204);
  }
  router.post('/governance/versions/:id/:action', jsonOnly, json, (request, response) => {
    const { id: version, action } = request.params;
    if (!Object.hasOwn(roles, action)) invalid('Unsupported governed transition.');
    requireRole(request.administrator, [roles[action]]);
    const reason = text(inputs(request.body, ['reason']).reason, 1000);
    return govern(() => governance.transition(id(version), action, reason, request.administrator), response);
  });
  router.post('/governance/snapshots/:id/review', jsonOnly, json, (request, response) => {
    requireRole(request.administrator, ['REVIEWER']);
    const { outcome, validUntil, reason } = inputs(request.body, ['outcome','validUntil','reason']);
    if (!['verified','uncertain','rejected'].includes(outcome) || typeof validUntil !== 'string' ||
        validUntil.length !== 24 || !Number.isFinite(Date.parse(validUntil)) || new Date(validUntil).toISOString() !== validUntil) invalid('Invalid factual review outcome or validity date.');
    return govern(() => governance.factualReview(id(request.params.id), { outcome, validUntil, reason: text(reason, 1000) }, request.administrator), response);
  });
  return router;
}

module.exports = { createAdminRouter };

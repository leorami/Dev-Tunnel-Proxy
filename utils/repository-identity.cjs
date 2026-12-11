'use strict';
/**
 * GitHub identity for this repository. The in-place rename keeps ID
 * 1049333078. Calliope provenance accepts the canonical slug and the
 * redirect alias; it does not treat a rename as a new repository.
 */
const REPOSITORY_ID = '1049333078';
const CANONICAL_REPOSITORY = 'leorami/pierloom';
const LEGACY_REPOSITORY = 'leorami/Dev-Tunnel-Proxy';
const ACCEPTED_REPOSITORIES = new Set([CANONICAL_REPOSITORY, LEGACY_REPOSITORY]);

function acceptedRepository(value) {
  return typeof value === 'string' && ACCEPTED_REPOSITORIES.has(value);
}

module.exports = {
  REPOSITORY_ID,
  CANONICAL_REPOSITORY,
  LEGACY_REPOSITORY,
  ACCEPTED_REPOSITORIES,
  acceptedRepository,
};

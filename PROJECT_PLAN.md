# Ancestor-Archive Project Plan

## Overview

**Ancestor-Archive** is a structured, non-destructive photo and document management system for genealogy projects. It provides ingestion, deduplication, metadata preservation, and searchable indexing of family archives.

## MVP Goals

- **Ingest** photos and documents from source folders while preserving originals.
- **Deduplicate** using content hashing and flexible conflict resolution.
- **Index** assets with canonical metadata (person, date, location, source, document type).
- **Search** by metadata filters and return results in multiple formats (CLI table, JSON, CSV).
- **Report** on archive health (missing metadata, duplicates, ingestion summaries).

## Success Criteria

- Deterministic ingestion (same input → same output).
- Original files never modified in place; all operations are append-only or read-only.
- Metadata schema validates all entries; "unknown" states are explicit.
- CLI is intuitive and supports both interactive and batch modes.
- Test coverage includes happy paths, edge cases, and error recovery.

## Project Phases

### Phase 1: Foundation (Week 1)

**Goal**: Define the canonical data model and ingestion rules.

**Deliverables**:

- Archive folder structure convention (e.g., `year/family/type/...`).
- Metadata schema (`asset`, `person`, `event`, `source` records).
- Asset ID strategy (UUIDs, sequential, content-hash-derived).
- Ingestion rules (file type support, conflict policies, sidecar merge strategy).
- Design doc with examples and rationale.

**Definition of Done**:

- Schema document reviewed and approved.
- Example archive layout created.
- No code yet; focus on design clarity.

### Phase 2: Core Engine (Weeks 2–3)

**Goal**: Implement the ingestion pipeline and index writer.

**Deliverables**:

- File scanner and validator (format checks, size limits, permission verification).
- Content hash generator (SHA256 for deduplication).
- Metadata extractor (EXIF, IPTC, file properties).
- Non-destructive copier (validate → compute hash → copy to archive → index entry).
- Index writer (SQLite or JSONL-based, with secondary indexes for queries).
- Error recovery and resume support.

**Definition of Done**:

- `npm run build` succeeds.
- Unit tests cover happy paths and error cases.
- Ingestion is atomic per file; partial state is recoverable.
- Duplicate detection works; policy is documented.

### Phase 3: Query + CLI UX (Week 4)

**Goal**: Ship a usable CLI for end-to-end workflows.

**Deliverables**:

- `ingest` command: scan source folder, validate, copy, and index.
- `search` command: filter by metadata, return formatted results.
- `report` command: health checks (missing metadata, dups, totals).
- `verify` command: validate index consistency and checksums.
- Output formats: table, JSON, CSV.
- Help text and usage examples.

**Definition of Done**:

- All four commands work on example archive.
- Output is human-readable and machine-parseable.
- Error messages guide recovery.
- `README.md` has usage examples for each command.

### Phase 4: Quality + Hardening (Week 5)

**Goal**: Ensure reliability, performance, and test coverage.

**Deliverables**:

- Comprehensive test suite (unit, integration, fixture-based).
- Performance profiling (ingest time, search latency on large archives).
- Failure mode testing (disk full, permission errors, malformed metadata).
- Documentation: architecture, schema reference, troubleshooting.
- Code review checklist.

**Definition of Done**:

- ≥80% line coverage on core modules.
- All tests pass locally and in CI.
- Example archive (100–500 files) ingests and searches in <5s.

### Phase 5: Release + Backlog Triage (Week 6)

**Goal**: Version, document, and plan next features.

**Deliverables**:

- v0.1.0 release candidate (npm package or GitHub release).
- Migration guide for manual archives.
- Sample archive walkthrough (screenshots, commands, output).
- Backlog grooming: identify P2 features and future phases.

**Definition of Done**:

- Release notes published.
- Example walkthrough executed successfully.
- GitHub issues created for backlog items.

## Backlog (Prioritized)

### P0: MVP (Required for v0.1)

- [ ] Define canonical archive layout and metadata schema.
- [ ] Implement file scanner and validator.
- [ ] Implement content hash deduplication.
- [ ] Implement index storage (SQLite or JSONL).
- [ ] Implement `ingest` CLI command.
- [ ] Implement `search` CLI command with metadata filters.
- [ ] Implement `report` CLI command.
- [ ] Add unit and integration tests.
- [ ] Update `README.md` with usage examples.

### P1: Polish + Extended Features

- [ ] Import sidecar metadata (`.json`, `.csv`).
- [ ] Metadata merge strategies (overwrite, merge, conflict flag).
- [ ] Thumbnail/preview generation for photos.
- [ ] `verify` command for index consistency.
- [ ] Batch operations (tag multiple assets, bulk metadata edit).
- [ ] Export archive index (snapshot formats).

### P2: Web + Advanced

- [ ] Web UI for browsing and search.
- [ ] Multi-user support with access control.
- [ ] Cloud storage backend support.
- [ ] Graph visualization (family trees, date timelines).

## Technical Decisions

### Storage

- **Index**: SQLite (simplicity, ACID, minimal dependencies) or JSONL (for simplicity).
- **Assets**: Filesystem with read-only archive layout; optional symlinks or copy-on-write.

### Metadata Model

- **Asset**: ID, filename, file type, size, content hash, date ingested.
- **Person**: name, alternate names, birth date, death date, tags.
- **Event**: date, location, description, asset references.
- **Source**: file path, imported date, format version.

### Deduplication

- **Exact duplicates**: same content hash → keep one canonical copy, flag others.
- **Probable duplicates**: fuzzy matching (perceptual hashing for photos) in Phase 2.

## Risks & Mitigation

| Risk                            | Mitigation                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------- |
| Metadata inconsistency          | Enforce schema validation; explicit "unknown" states.                        |
| Large archives (1000s of files) | Stream processing; checkpoint/resume support; lazy index loading.            |
| Duplicate ambiguity             | Separate exact (hash) from probable (perceptual); clear policy.              |
| Accidental modification         | All operations read-only or append-only; no in-place edits; backup strategy. |
| Sidecar metadata conflicts      | Explicit merge strategies; audit trail of changes.                           |

## Immediate Next Steps

1. **Review & finalize** this plan with stakeholders.
2. **Design Phase 1 deliverables**: archive layout, metadata schema, ID strategy.
3. **Set up CI/CD**: GitHub Actions for test runs and linting.
4. **Create milestone board**: track Phase 1 tasks.
5. **Kick off Phase 1 implementation**: schema docs + example layout.

## Definitions of Done

### Feature-Level DoD

- [ ] Code is linted and formatted (`npm run lint` and `npm run format` pass).
- [ ] Unit tests cover happy paths and edge cases.
- [ ] Integration tests on example archive.
- [ ] No console warnings or errors on happy path.
- [ ] `README.md` includes usage examples.
- [ ] Commit message references an issue or milestone.

### Release-Level DoD

- [ ] All features in phase completed and tested.
- [ ] Release notes drafted.
- [ ] Version bumped.
- [ ] Tagged and released.

## Timeline

| Phase                       | Weeks | Start  | End    |
| --------------------------- | ----- | ------ | ------ |
| Foundation (Schema, Layout) | 1     | Week 1 | Week 1 |
| Core Engine (Ingest, Index) | 2     | Week 2 | Week 3 |
| CLI + UX (Search, Report)   | 1     | Week 4 | Week 4 |
| Quality + Hardening         | 1     | Week 5 | Week 5 |
| Release                     | 1     | Week 6 | Week 6 |

**Estimated Total**: 6 weeks to MVP (v0.1.0).

---

**Last Updated**: 2026-04-06  
**Status**: Planning phase

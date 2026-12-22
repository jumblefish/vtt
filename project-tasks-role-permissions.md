
Multi-Agent Implementation Plan: Role Permissions, Campaign Management, and Session Persistence

Project: Jumblefish VTT
Status: Proposed
Implementation Strategy: Orchestrated, milestone-based multi-agent development

1. Objectives

Implement a secure multiplayer permission system and reliable campaign persistence and recovery system while preserving existing VTT functionality.

The implementation covers two major areas:

Part A — Role Permissions and Access Control

- Role-based campaign permissions.
- Character ownership and field-level permissions.
- Token ownership and movement permissions.
- Map note visibility and editing permissions.
- GM and Assistant GM permission management.
- Configurable player action approval.
- Secure enforcement of permissions across all mutation pathways.

Part B — Session Management and Persistence

- Improved IndexedDB persistence.
- Reliable save-state tracking.
- Automatic campaign snapshots.
- Session history and version restoration.
- Recovery from interrupted saves.
- Import validation and campaign overwrite protection.

The existing application architecture and IndexedDB implementation should be preserved wherever practical. Avoid unnecessary rewrites or changes to unrelated functionality.

2. Multi-Agent Development Strategy

2.1 Operating Model

Use one orchestrating agent responsible for architecture, planning, coordination, and integration, supported by specialized implementation agents and an independent QA/security reviewer.

Do not divide the project into numerous independent agents that all modify shared application infrastructure.

The orchestrator owns the overall implementation strategy and delegates bounded tasks with explicit inputs, outputs, and acceptance criteria.

Agent Responsibilities

Agent | Primary Responsibility
Orchestrator | Architecture, planning, coordination, integration
Agent 1 | Permission and authorization core
Agent 2 | Character, token, note, and action workflows
Agent 3 | Persistence, snapshots, recovery, and import
Agent 4 | User interface and user workflows
QA/Security Reviewer | Independent testing, security review, regression detection

Agents may be spawned dynamically for research, codebase exploration, testing, or specialized reviews. These are supporting assignments, not additional permanent ownership areas.

2.2 Orchestrator Responsibilities

The orchestrator must:

1. Inspect the existing repository before assigning implementation work.
2. Identify application architecture, frameworks, state management, persistence, and existing conventions.
3. Identify shared dependencies and integration points.
4. Establish implementation contracts before parallel development begins.
5. Divide work into independently implementable tasks.
6. Assign explicit ownership of files and subsystems.
7. Prevent conflicting modifications to shared files.
8. Review agent findings and implementation proposals.
9. Coordinate integration continuously.
10. Run the full test suite after each major milestone.
11. Resolve disagreements between agents using the existing architecture and project requirements.
12. Ensure all changes preserve existing functionality.
13. Maintain a single authoritative implementation checklist.
14. Produce a final implementation and verification report.

The orchestrator should not blindly accept agent-generated implementations. Every implementation must be reviewed and validated.

2.3 Mandatory Agent Operating Rules

All agents must follow these rules:

- Inspect existing code before proposing changes.
- Follow existing project conventions unless there is a documented reason to change them.
- Do not independently redesign shared architecture.
- Do not modify another agent's owned subsystem without coordination.
- Do not duplicate existing functionality.
- Do not introduce dependencies without justification.
- Do not make speculative changes outside the assigned scope.
- Add or update tests alongside implementation.
- Document new APIs and important architectural decisions.
- Report assumptions, unresolved questions, and integration requirements.
- Run relevant tests before reporting completion.
- Never claim functionality is implemented without verifying it.

Parallel Development Rules

Parallel implementation is permitted only when subsystem boundaries are sufficiently clear.

When agents need to modify the same files:

1. The orchestrator establishes a single owner.
2. Other agents provide proposed changes or patches to that owner.
3. Shared changes are integrated centrally.
4. Integration conflicts are resolved before additional dependent work proceeds.

Use separate branches or isolated worktrees when supported by the development environment.

Avoid parallelizing changes to shared state management, persistence infrastructure, permission evaluation, or central application initialization.

3. Phase 0 — Repository Discovery and Architecture Assessment

Priority: Critical

This phase must be completed before implementation begins.

Orchestrator

Inspect the repository and establish an accurate understanding of the existing application.

Supporting Agent Assignments

Discovery Agent A — Application Architecture

- Identify the application entry points.
- Map major components and modules.
- Identify state management architecture.
- Identify campaign, user, character, token, and note data structures.
- Identify existing multiplayer and session functionality.
- Identify existing command and mutation pathways.

Discovery Agent B — Persistence Architecture

- Identify IndexedDB implementation.
- Identify database schemas and object stores.
- Identify existing save and load operations.
- Identify import/export functionality.
- Identify campaign serialization and deserialization.
- Identify existing backup or recovery mechanisms.

Discovery Agent C — Security and Permissions

- Identify existing authentication and user identity mechanisms.
- Identify campaign membership and role concepts.
- Identify all state mutation pathways.
- Identify current permission checks.
- Identify potential information disclosure pathways.
- Identify any existing security assumptions.

Deliverables

- Architecture overview.
- Relevant source-file inventory.
- Existing data model documentation.
- Persistence architecture assessment.
- Authorization pathway inventory.
- Dependency and integration map.
- Identified risks and compatibility concerns.

Acceptance Criteria

The orchestrator must understand how the current application works before approving the implementation architecture.

Do not assume that proposed data structures in this document match the existing application.

4. Phase 1 — Architecture and Implementation Contracts

Priority: Critical

The orchestrator establishes the shared architectural contracts used by all implementation agents.

These contracts should be reviewed before parallel implementation begins.

4.1 Permission Architecture

Establish a centralized authorization model supporting:

- Campaign roles.
- Individual resource ownership.
- Explicit object-level permissions.
- Field-level permissions.
- Configurable Assistant GM permissions.
- Default-deny behavior.
- Campaign isolation.

Suggested conceptual API:

js

can(userId, action, resource, context)

getUserRole(userId, campaignId)

getUserPermissions(userId, campaignId)

getResourcePermissions(resource)

isResourceOwner(userId, resource)


These are conceptual interfaces, not mandatory function signatures. Adapt them to the existing application architecture.

All authorization-sensitive operations must be enforced in the underlying application logic, not just the UI.

4.2 Persistence Architecture

Preserve IndexedDB as the primary persistence foundation.

Establish shared contracts for:

- Save lifecycle.
- Save status.
- Snapshot creation.
- Snapshot metadata.
- Snapshot retention.
- Recovery detection.
- Version restoration.
- Import validation.

The save manager and snapshot manager must use a consistent representation of campaign state and successful persistence.

4.3 Integration Contracts

Before implementation, document:

- Shared data structures.
- Module interfaces.
- Event and notification mechanisms.
- Persistence boundaries.
- Error handling conventions.
- Test expectations.
- Migration and backward-compatibility requirements.

Deliverable: An architecture decision record and approved implementation contracts.

5. Phase 2 — Parallel Core Implementation

Once contracts are approved, implementation agents may work concurrently on independent subsystems.

Agent 1 — Permission and Authorization Core

Priority: Critical
Ownership: Centralized permission architecture.

Responsibilities

- [ ]Implement centralized permission evaluation.
- [ ]Define role identifiers and permission identifiers.
- [ ]Implement role-to-permission mappings.
- [ ]Implement campaign-specific role assignments.
- [ ]Support configurable Assistant GM permissions.
- [ ]Implement object-level permission evaluation.
- [ ]Implement permission inheritance where appropriate.
- [ ]Implement explicit permission overrides.
- [ ]Implement default-deny behavior.
- [ ]Ensure GM permissions cannot be accidentally restricted by player-level settings.
- [ ]Support permission changes during active sessions.
- [ ]Validate authorization context and campaign membership.
- [ ]Provide consistent authorization errors.
- [ ]Document permission interfaces.
- [ ]Add unit and integration tests.

Role Definitions

GM

- Full campaign administration.
- Access to all campaign resources.
- Permission and ownership management.
- Action approval and rejection.
- Session backup and restoration.

Assistant GM

- Explicitly assigned GM capabilities.
- No automatic access to every GM permission.
- Configurable campaign-specific permissions.

Player

- Access to player-visible campaign content.
- Access to assigned characters.
- Control of authorized tokens.
- Access to permitted character fields.

Spectator

- Read-only access to player-visible content.
- No campaign modifications.
- No character or token control.

Initial Permission Matrix

Capability | GM | Assistant GM | Player | Spectator
View player map | Yes | Configurable | Yes | Yes
View own character | Yes | Configurable | Yes | Read-only
Edit own character | Yes | Configurable | Yes | No
Edit other characters | Yes | Configurable | No | No
Move own token | Yes | Configurable | Yes | No
Move other tokens | Yes | Configurable | No | No
Manage notes | Yes | Configurable | No | No
Manage campaign | Yes | Configurable | No | No
Approve actions | Yes | Configurable | No | No
Manage users and roles | Yes | Configurable | No | No
Manage backups | Yes | Configurable | No | No
Restore versions | Yes | Configurable | No | No

Deliverables

- Permission service.
- Role definitions.
- Permission registry.
- Permission evaluation interfaces.
- Unit tests.
- Integration documentation.

Agent 2 — Campaign Objects and Action Workflows

Priority: Critical
Ownership: Character, token, note, and action-level functionality.

This agent owns the integration of the permission system into campaign resources and player actions.

It must use Agent 1's approved authorization interfaces rather than creating its own permission logic.

2.1 Character Ownership

- [ ]Inspect existing character data structures.
- [ ]Implement persistent character ownership.
- [ ]Associate users with character IDs.
- [ ]Support multiple characters per player where permitted.
- [ ]Support unassigned characters.
- [ ]Allow GM ownership reassignment.
- [ ]Prevent unauthorized ownership changes.
- [ ]Prevent players from modifying other players' characters.
- [ ]Prevent players from modifying GM-controlled NPCs.
- [ ]Enforce field-level editing permissions.
- [ ]Ensure ownership survives reloads.
- [ ]Add authorization tests.

Suggested conceptual model:

js

{
  id: "character-001",
  ownership: {
    ownerUserId: "user-001",
    controlledBy: ["user-001"],
    controlMode: "player"
  }
}


Adapt the model to the existing character representation.

2.2 Character Field-Level Permissions

Field | Player | GM
Name | Configurable | Yes
Biography | Yes | Yes
Ability scores | Configurable | Yes
Inventory | Yes | Yes
Equipment | Yes | Yes
Experience | Configurable | Yes
Hit points | Yes | Yes
Conditions | Configurable | Yes
Ownership | No | Yes
GM notes | No | Yes

GM-only information must never be exposed through player-facing APIs or serialized responses.

2.3 Token Permissions

- [ ]Add token ownership.
- [ ]Support token movement permissions.
- [ ]Support token visibility permissions.
- [ ]Support token editing permissions.
- [ ]Support token deletion permissions.
- [ ]Support GM-controlled tokens.
- [ ]Support ownership reassignment.
- [ ]Enforce authorization in all token mutation pathways.
- [ ]Add tests.

2.4 Map Note Permissions

- [ ]Support GM-only notes.
- [ ]Support player-visible notes.
- [ ]Support individually shared notes.
- [ ]Support note visibility permissions.
- [ ]Support note editing permissions.
- [ ]Support note deletion permissions.
- [ ]Support inherited and explicit permissions.
- [ ]Prevent unauthorized permission modifications.
- [ ]Ensure unauthorized users cannot retrieve hidden notes.
- [ ]Add tests.

2.5 GM Action Approval Workflow

Implement an optional approval workflow for configurable player action categories.

Supported categories should include:

- Character sheet modifications.
- Inventory changes.
- Equipment changes.
- Movement actions.
- Item usage.
- Spell casting.
- Token modifications.
- Other campaign-defined actions.

Tasks:

- [ ]Define action request data structures.
- [ ]Implement configurable approval requirements.
- [ ]Implement action submission.
- [ ]Implement pending approval state.
- [ ]Implement GM approval.
- [ ]Implement GM rejection.
- [ ]Record requesting user.
- [ ]Record reviewing user.
- [ ]Record timestamps.
- [ ]Record rejection reasons.
- [ ]Implement notifications.
- [ ]Prevent duplicate approval processing.
- [ ]Prevent users from approving their own requests.
- [ ]Ensure rejected actions never mutate campaign state.
- [ ]Revalidate permissions and action validity before execution.
- [ ]Record approval history.
- [ ]Add concurrency and authorization tests.

Important: Approval is not authorization. An action must first be authorized for submission, and its permissions must be checked again before execution.

Deliverables

- Character ownership integration.
- Field-level authorization.
- Token permissions.
- Note permissions.
- Action request service.
- Approval workflow.
- Unit and integration tests.

Agent 3 — Persistence, Snapshots, Recovery, and Import

Priority: Critical
Ownership: IndexedDB persistence and campaign recovery.

Preserve the existing IndexedDB implementation as the primary storage mechanism.

3.1 Save Manager

- [ ]Inspect existing save/load implementation.
- [ ]Centralize save status tracking.
- [ ]Implement save-state transitions.
- [ ]Track the last successful save timestamp.
- [ ]Support manual and automatic saves.
- [ ]Handle overlapping save operations.
- [ ]Handle save failures.
- [ ]Implement recoverable retry behavior.
- [ ]Ensure successful status is only reported after persistence completes.
- [ ]Support pending changes.
- [ ]Add tests.

Required save states:

State | UI Display
Saving | Saving...
Saved | Saved
Unsaved changes | Unsaved changes
Failed | Save failed
Recovery available | Recovery available

3.2 Automatic Snapshot Manager

- [ ]Implement periodic snapshots.
- [ ]Make the interval configurable.
- [ ]Establish a sensible default interval.
- [ ]Capture consistent campaign state.
- [ ]Create immutable snapshots.
- [ ]Record campaign ID.
- [ ]Record snapshot ID.
- [ ]Record version.
- [ ]Record creation timestamp.
- [ ]Distinguish autosave, manual, and pre-restore snapshots.
- [ ]Avoid duplicate snapshots when state has not changed.
- [ ]Avoid blocking normal gameplay.
- [ ]Handle interrupted snapshot creation.
- [ ]Maintain the previous successful snapshot.
- [ ]Implement configurable retention.
- [ ]Protect recovery snapshots from deletion.

Suggested conceptual model:

js

{
  id: "snapshot-001",
  campaignId: "campaign-001",
  version: 1,
  type: "autosave",
  createdAt: "2026-12-20T12:00:00Z",
  status: "complete",
  metadata: {
    description: "Automatic session backup"
  },
  data: {}
}


3.3 Snapshot Retention

- [ ]Keep recent successful autosaves.
- [ ]Preserve manually created snapshots.
- [ ]Preserve snapshots referenced by recovery records.
- [ ]Allow GM-controlled retention settings.
- [ ]Never delete the only known-good recovery snapshot.
- [ ]Ensure cleanup does not interfere with active operations.

3.4 Recovery and Version History

- [ ]Detect incomplete or interrupted saves.
- [ ]Identify the previous successful autosave.
- [ ]Detect recovery availability.
- [ ]Notify the GM when recovery is available.
- [ ]Support recovery after browser refresh or unexpected termination.
- [ ]List campaign snapshots.
- [ ]Display timestamps, versions, and descriptions.
- [ ]Allow snapshot inspection.
- [ ]Allow restoration of previous versions.
- [ ]Create a safety snapshot before restoration.
- [ ]Validate restored data before committing.
- [ ]Prevent partial campaign restoration.
- [ ]Verify successful restoration.
- [ ]Update save status after restoration.

3.5 Import Validation and Overwrite Protection

- [ ]Inspect existing import/export functionality.
- [ ]Define expected import schema.
- [ ]Validate campaign structure.
- [ ]Validate required fields.
- [ ]Validate semantic relationships.
- [ ]Validate characters.
- [ ]Validate map and token references.
- [ ]Validate world and room references where applicable.
- [ ]Validate supported schema versions.
- [ ]Detect malformed data.
- [ ]Detect duplicate identifiers.
- [ ]Detect missing references.
- [ ]Detect unsupported versions.
- [ ]Provide detailed validation errors.
- [ ]Distinguish fatal errors from warnings.
- [ ]Validate before modifying active campaign state.
- [ ]Detect campaign overwrite conflicts.
- [ ]Require explicit confirmation before overwriting.
- [ ]Preserve the existing campaign until import validation succeeds.
- [ ]Ensure failed imports do not corrupt existing data.
- [ ]Add import/export regression tests.

Deliverables

- Save manager.
- Save status API.
- Snapshot manager.
- Snapshot retention.
- Recovery manager.
- Version history.
- Restore workflow.
- Import validation.
- Overwrite protection.
- Persistence tests.

Agent 4 — User Interface and User Workflows

Priority: High
Ownership: UI implementation and integration with backend services.

This agent should begin with UI discovery and component mapping. It may implement UI shells in parallel with backend development, but must use approved service contracts.

4.1 Permission Management UI

- [ ]Add campaign role management.
- [ ]Add player role assignment.
- [ ]Add Assistant GM configuration.
- [ ]Add character ownership assignment.
- [ ]Add token permission editor.
- [ ]Add note permission editor.
- [ ]Add permission-denied feedback.
- [ ]Display role indicators.
- [ ]Display ownership indicators.
- [ ]Hide unavailable actions from unauthorized users.
- [ ]Add confirmation dialogs for sensitive changes.
- [ ]Reflect permission changes immediately.

4.2 Action Approval UI

- [ ]Add pending action approval panel.
- [ ]Display requesting player.
- [ ]Display requested action.
- [ ]Add approve and reject controls.
- [ ]Support rejection reasons.
- [ ]Display request status.
- [ ]Display approval history.
- [ ]Provide player-facing notifications.

4.3 Session Management UI

- [ ]Display save status.
- [ ]Display last-saved timestamp.
- [ ]Display unsaved changes.
- [ ]Display save failures.
- [ ]Display recovery availability.
- [ ]Add session version history.
- [ ]Display snapshot metadata.
- [ ]Add snapshot inspection.
- [ ]Add version restoration controls.
- [ ]Add recovery confirmation.
- [ ]Add import validation feedback.
- [ ]Add overwrite confirmation.

Suggested UI Organization

1. Campaign Roles
2. Player Management
3. Character Ownership
4. Token Permissions
5. Note Permissions
6. Pending Actions
7. Assistant GM Configuration
8. Session Save Status
9. Session History
10. Recovery
11. Import and Export

Deliverables

- Permission management UI.
- Ownership management UI.
- Action approval interface.
- Save status interface.
- Session history interface.
- Recovery interface.
- Import validation interface.
- UI tests.

6. Phase 3 — Integration and Continuous Verification

Priority: Critical

The orchestrator owns integration.

Do not wait until every agent has finished to integrate their work.

Integration Sequence

1. Approve shared architecture and contracts.
2. Integrate Agent 1's permission core.
3. Integrate Agent 2's character, token, note, and action services.
4. Integrate Agent 3's persistence services.
5. Integrate Agent 4's UI against the approved interfaces.
6. Run cross-system integration tests.
7. Resolve compatibility and regression issues.

Agents may continue independent work while completed components are integrated.

Integration Requirements

- [ ]Shared APIs are consistent.
- [ ]No duplicated authorization logic.
- [ ]No duplicated persistence logic.
- [ ]No circular dependencies.
- [ ]No conflicting ownership models.
- [ ]No incompatible campaign state representations.
- [ ]No unauthorized mutation pathways.
- [ ]No unintended changes to existing workflows.
- [ ]All required tests pass.

7. Phase 4 — Independent QA and Security Review

Priority: Critical

The QA/Security Reviewer must independently assess the implementation.

It should not simply repeat the implementation agents' conclusions.

The reviewer should inspect actual code and test behavior.

7.1 Authorization Security

- [ ]Audit every character mutation pathway.
- [ ]Audit every token mutation pathway.
- [ ]Audit every note mutation pathway.
- [ ]Audit command parser mutation pathways.
- [ ]Audit campaign state mutation pathways.
- [ ]Verify authorization outside the UI.
- [ ]Verify default-deny behavior.
- [ ]Test unauthorized character modification.
- [ ]Test unauthorized token movement.
- [ ]Test unauthorized note editing.
- [ ]Test role escalation attempts.
- [ ]Test ownership reassignment restrictions.
- [ ]Test Assistant GM boundaries.
- [ ]Test spectator read-only restrictions.
- [ ]Test campaign switching and permission isolation.
- [ ]Verify GM-only information is not exposed to players.

7.2 Action Approval Security

- [ ]Verify authorization before submission.
- [ ]Verify authorization again before execution.
- [ ]Test stale approval requests.
- [ ]Test simultaneous approval attempts.
- [ ]Test duplicate processing.
- [ ]Verify rejection cannot mutate campaign state.
- [ ]Verify approval history is accurate.

7.3 Persistence Reliability

- [ ]Test normal saves.
- [ ]Test overlapping saves.
- [ ]Test failed saves.
- [ ]Test interrupted snapshots.
- [ ]Test recovery after browser refresh.
- [ ]Test recovery after unexpected termination.
- [ ]Test snapshot retention.
- [ ]Test restoration of previous versions.
- [ ]Test interrupted restoration.
- [ ]Verify the last known-good snapshot is preserved.
- [ ]Verify no partial campaign restoration occurs.

7.4 Import Safety

- [ ]Test malformed campaign imports.
- [ ]Test unsupported schema versions.
- [ ]Test duplicate identifiers.
- [ ]Test missing references.
- [ ]Test overwrite protection.
- [ ]Verify failed imports do not corrupt existing campaigns.

7.5 Regression Testing

- [ ]Verify existing single-player functionality.
- [ ]Verify existing campaign functionality.
- [ ]Verify existing map functionality.
- [ ]Verify existing character functionality.
- [ ]Verify existing token functionality.
- [ ]Verify existing save/load workflows.
- [ ]Verify existing import/export workflows.

Deliverables

- Security audit report.
- Authorization regression suite.
- Persistence reliability report.
- Integration test results.
- Identified defects and severity.
- Final acceptance recommendation.

8. Phase 5 — Final Acceptance

The orchestrator is responsible for final acceptance.

Implementation is not complete merely because agents report that their tasks are finished.

Acceptance Requirements

- [ ]All agreed functionality is implemented.
- [ ]Existing application architecture is preserved where practical.
- [ ]All authorization-sensitive operations are protected.
- [ ]All roles behave according to the permission matrix.
- [ ]Assistant GM permissions are configurable.
- [ ]Character ownership persists correctly.
- [ ]Token and note permissions work correctly.
- [ ]Action approval works correctly.
- [ ]Save status is accurate.
- [ ]Automatic snapshots work correctly.
- [ ]Recovery works correctly.
- [ ]Version restoration works correctly.
- [ ]Import validation works correctly.
- [ ]Overwrite protection works correctly.
- [ ]Existing functionality has not regressed.
- [ ]Required tests pass.
- [ ]Security review has no unresolved critical or high-severity findings.
- [ ]Documentation is updated.

Final Report

The orchestrator must produce a concise report containing:

1. Implemented functionality.
2. Architectural changes.
3. Files and modules modified.
4. Tests executed and their results.
5. Security review findings.
6. Known limitations.
7. Deferred work, if any.
8. Confirmation of backward compatibility.

Do not claim completion for features that have not been verified.

9. Execution Strategy and Dependencies

The following sequence is the recommended implementation order.

Phase | Work | Parallelism
0 | Repository discovery | High
1 | Architecture and contracts | Primarily sequential
2A | Permission core | Parallel with persistence foundation
2B | Campaign object workflows | Depends on permission contracts
2C | Persistence and recovery | Parallel with permission work
2D | UI implementation | Parallel where contracts permit
3 | Integration | Continuous
4 | QA and security review | Continuous, with final audit
5 | Final acceptance | Sequential

Important Dependency Rules

- Agent 2 depends on Agent 1's permission interfaces.
- Agent 4 depends on the approved backend contracts.
- Agent 3 must preserve existing persistence compatibility.
- The orchestrator controls shared architecture and integration.
- The QA/Security Reviewer can begin reviewing completed components without waiting for the entire project.

10. Definition of Done for Every Agent Task

Every assigned task must meet the following requirements:

1. Implementation follows approved architecture.
2. Existing functionality remains compatible.
3. Relevant tests are added or updated.
4. Relevant tests pass.
5. Error handling is implemented.
6. Security implications are addressed.
7. No unrelated modifications are included.
8. Documentation is updated where necessary.
9. Integration dependencies are documented.
10. The agent provides a completion report.

Each completion report must include:

- What was implemented.
- Files changed.
- APIs or interfaces introduced or modified.
- Tests executed.
- Test results.
- Known limitations.
- Remaining dependencies.
- Any architectural decisions requiring orchestrator approval.

11. Instructions to the Orchestrator

Treat this document as the authoritative project implementation plan.

Before delegating implementation:

1. Inspect the repository.
2. Understand the existing application.
3. Identify existing functionality that can be reused.
4. Identify architectural risks.
5. Establish shared interfaces.
6. Break work into bounded implementation tasks.
7. Assign ownership and dependencies.
8. Establish acceptance criteria.

Do not launch all agents simultaneously simply because they are available.

Use agents when parallel execution provides a meaningful advantage. Prefer sequential execution when tasks share files, state models, or architectural decisions.

Agents should be treated as specialized contributors, not independent architects.

The orchestrator remains accountable for the overall design, implementation quality, integration, and final result.

Primary success criterion: Deliver a secure, reliable, maintainable implementation that integrates naturally into the existing Jumblefish VTT application without unnecessary architectural disruption.

My additional recommendations

There are a few things I'd emphasize beyond the rewritten document.

1. Don't run all five agents continuously

The orchestrator should dynamically allocate work. For example:

- During discovery, three research agents can work simultaneously.
- During permission implementation, Agent 1 should establish the interfaces before Agent 2 starts dependent implementation.
- Persistence can be developed independently once its contracts are agreed upon.
- UI work can proceed against agreed interfaces using mocks.
- QA should review completed components as they become available.

This is more efficient than keeping every agent active.

2. Make security a release blocker

The most important architectural concern is ensuring permissions are enforced at the actual mutation and data-access boundaries.

Hiding buttons from players is not security. Nor is checking permissions only when an action is submitted.

The application must prevent unauthorized reads and writes, including through alternative mutation pathways and stale requests.

3. Require the orchestrator to understand the codebase

This is probably the biggest improvement over the original document.

Agents should not independently invent how Jumblefish VTT ought to work. They should discover how it actually works, then implement the requested functionality within that architecture.

4. Consider whether approval workflows should be optional

Not every campaign needs GM approval for every player action. The approval system should be configurable by action category, with ordinary authorized actions continuing to work without unnecessary interruption.
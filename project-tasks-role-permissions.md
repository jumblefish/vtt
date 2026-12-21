
Multi-Agent Implementation Plan: Role Permissions and Session Management

Project: Jumblefish VTT
Features: Role-Based Permissions, Character Ownership, Action Approval, Object-Level Access Control, Session Persistence and Recovery
Status: Proposed
Implementation strategy: Parallel multi-agent development
Primary objective: Establish a secure, flexible multiplayer permission system and a reliable campaign persistence and recovery system while preserving existing VTT functionality.

PART 1 — ROLE PERMISSIONS AND ACCESS CONTROL

1. Objectives

Implement a centralized permission system that determines what each connected user can view, modify, control, and approve.

The system must support four primary roles:

Role | Permissions
GM | Full access to all campaign functionality
Player | View map, move own token, view and manage own character
Spectator | Read-only player view
Assistant GM | Manage selected GM functions

The system must support both role-based permissions and individual object-level permissions.

Core requirements:

- Centralized permission evaluation.
- Character ownership enforcement.
- Token ownership enforcement.
- Note visibility and editing permissions.
- GM approval and rejection of player actions.
- Configurable Assistant GM permissions.
- Protection against unauthorized modifications.
- Consistent permission enforcement across UI and application logic.
- Compatibility with existing single-player and campaign workflows.

2. Permission Architecture

Implement a centralized access-control architecture.

text

CAMPAIGN
  |
  └── USERS
       |
       ├── GM
       |    └── Full campaign access
       |
       ├── Assistant GM
       |    └── Assigned GM permissions
       |
       ├── Player
       |    ├── Own character sheet
       |    ├── Own token
       |    └── Player-visible map
       |
       └── Spectator
            └── Read-only player view

ACCESS CONTROL
  |
  ├── Role permissions
  ├── Character ownership
  ├── Token permissions
  ├── Note permissions
  ├── Action approval
  └── Visibility restrictions


2.1 Central Permission Service

Create a centralized permission service responsible for evaluating access requests.

Suggested API:

js

can(userId, action, resource, context)

getUserRole(userId, campaignId)

getUserPermissions(userId, campaignId)

getResourcePermissions(resourceId)

setResourcePermissions(resourceId, permissions)

isResourceOwner(userId, resource)

canModifyCharacter(userId, characterId)

canControlToken(userId, tokenId)

canViewNote(userId, noteId)


All permission-sensitive operations must use this service.

The UI must not be treated as the security boundary. Authorization must also be enforced in the underlying state mutation and persistence pathways.

3. Agent Assignments

Agent 1 — Role and Permission Core

Priority: Critical
Ownership: Permission architecture and role definitions

Tasks

- [ ]Inspect existing user, campaign, and session state structures.
- [ ]Define the four primary roles.
- [ ]Implement a centralized permission registry.
- [ ]Define permission identifiers and resource types.
- [ ]Implement role-to-permission mappings.
- [ ]Implement permission evaluation.
- [ ]Implement permission inheritance where appropriate.
- [ ]Implement explicit permission overrides.
- [ ]Implement default-deny behavior for unauthorized operations.
- [ ]Ensure GM permissions cannot accidentally be restricted by player-level settings.
- [ ]Support configurable Assistant GM permissions.
- [ ]Support campaign-specific role assignments.
- [ ]Support permission changes during an active session.
- [ ]Add permission validation and error handling.
- [ ]Document the permission API.

Initial role permission matrix

Capability | GM | Assistant GM | Player | Spectator
View map | Yes | Yes | Yes | Yes
View own character | Yes | Yes | Yes | Read-only
Edit own character | Yes | Configurable | Yes | No
Edit other characters | Yes | Configurable | No | No
Move own token | Yes | Configurable | Yes | No
Move other tokens | Yes | Configurable | No | No
Create tokens | Yes | Configurable | No | No
Delete tokens | Yes | Configurable | No | No
Create notes | Yes | Configurable | No | No
Edit notes | Yes | Configurable | No | No
Manage campaign | Yes | Configurable | No | No
Approve player actions | Yes | Configurable | No | No
Reject player actions | Yes | Configurable | No | No
Manage users and roles | Yes | Configurable | No | No
Manage session backups | Yes | Configurable | No | No
Restore session versions | Yes | Configurable | No | No

Important: Assistant GM permissions must be explicitly configurable. The table describes possible permissions, not automatic access to every GM capability.

Deliverables

- Permission service.
- Role definitions.
- Permission registry.
- Role matrix.
- Unit tests.

Agent 2 — Character Ownership and Character Sheet Permissions

Priority: Critical
Ownership: Character ownership and sheet security

Tasks

- [ ]Inspect existing character sheet data structures.
- [ ]Introduce a persistent character ownership field.
- [ ]Associate player accounts with character IDs.
- [ ]Allow players to control their assigned characters.
- [ ]Allow players to edit their own character sheets.
- [ ]Prevent players from modifying characters owned by other players.
- [ ]Prevent players from changing character ownership.
- [ ]Prevent players from modifying GM-controlled NPCs.
- [ ]Support GM reassignment of character ownership.
- [ ]Support unassigned characters.
- [ ]Support multiple characters per player if permitted by campaign settings.
- [ ]Define which character fields players can edit.
- [ ]Support GM-controlled fields and values.
- [ ]Ensure character ownership persists across reloads.
- [ ]Enforce authorization in all character mutation operations.

Suggested ownership model

js

{
  id: "character-001",
  name: "Example Character",

  ownership: {
    ownerUserId: "user-001",
    controlledBy: ["user-001"],
    controlMode: "player"
  },

  permissions: {
    view: ["owner", "gm"],
    edit: ["owner", "gm"],
    manage: ["gm"]
  }
}


Field-level permissions

The following distinction should be supported:

Character field | Player | GM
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

The implementation must avoid exposing GM-only fields through player-facing interfaces or APIs.

Deliverables

- Character ownership model.
- Character authorization integration.
- Character sheet permission controls.
- Ownership management UI.
- Tests.

Agent 3 — Token and Note Object-Level Permissions

Priority: High
Ownership: Individual map object authorization

Tasks

- [ ]Inspect existing token and map note structures.
- [ ]Add permission metadata to tokens.
- [ ]Add permission metadata to notes.
- [ ]Support token ownership.
- [ ]Support token movement permissions.
- [ ]Support token visibility permissions.
- [ ]Support token editing permissions.
- [ ]Support token deletion permissions.
- [ ]Support note visibility permissions.
- [ ]Support note editing permissions.
- [ ]Support note deletion permissions.
- [ ]Support GM-only notes.
- [ ]Support player-visible notes.
- [ ]Support individually shared notes.
- [ ]Support permissions inherited from campaign roles.
- [ ]Support explicit object-level overrides.
- [ ]Prevent players from changing their own permissions.
- [ ]Ensure object permissions are enforced independently of UI visibility.

Suggested token permissions

js

{
  id: "token-001",

  ownership: {
    ownerUserId: "user-001"
  },

  permissions: {
    view: ["owner", "gm"],
    move: ["owner", "gm"],
    edit: ["gm"],
    delete: ["gm"]
  }
}


Suggested note permissions

js

{
  id: "note-001",

  permissions: {
    view: ["gm"],
    edit: ["gm"],
    delete: ["gm"]
  },

  visibility: "gm-only"
}


Deliverables

- Token permission integration.
- Note permission integration.
- GM permission editor.
- Tests.

Agent 4 — GM Action Approval Workflow

Priority: High
Ownership: Player action requests and approval

Objectives

Allow the GM to approve or reject selected player actions before they are committed.

Tasks

- [ ]Define an action request data model.
- [ ]Identify player actions that may require approval.
- [ ]Implement configurable approval requirements.
- [ ]Implement action submission.
- [ ]Implement pending approval state.
- [ ]Implement GM approval.
- [ ]Implement GM rejection.
- [ ]Implement approval notifications.
- [ ]Implement rejection notifications.
- [ ]Implement approval history.
- [ ]Record the requesting player.
- [ ]Record the approving or rejecting GM.
- [ ]Record timestamps.
- [ ]Record rejection reasons.
- [ ]Prevent duplicate approval processing.
- [ ]Prevent players from approving their own requests.
- [ ]Ensure rejected actions do not mutate campaign state.
- [ ]Ensure approved actions are revalidated before execution.
- [ ]Support direct execution for actions that do not require approval.

Suggested action request model

js

{
  id: "action-request-001",

  campaignId: "campaign-001",
  actorUserId: "user-001",

  action: {
    type: "character-modification",
    targetId: "character-001",
    changes: {}
  },

  status: "pending",

  requestedAt: "2026-12-20T12:00:00Z",

  reviewedBy: null,
  reviewedAt: null,
  rejectionReason: null
}


Action lifecycle

text

PLAYER SUBMITS ACTION
        |
        v
  CHECK PERMISSIONS
        |
        v
  APPROVAL REQUIRED?
      /       \
    YES        NO
     |          |
     v          v
   PENDING    EXECUTE
     |
     v
  GM REVIEW
   /     \
APPROVE  REJECT
  |        |
  v        v
REVALIDATE  NOTIFY PLAYER
  |
  v
EXECUTE
  |
  v
NOTIFY PLAYER


Approval configuration

The GM must be able to configure which action categories require approval.

Suggested categories:

- [ ]Character sheet changes.
- [ ]Inventory changes.
- [ ]Equipment changes.
- [ ]Movement actions.
- [ ]Item usage.
- [ ]Spell casting.
- [ ]Token modifications.
- [ ]Other campaign-defined actions.

Approval must not be a substitute for authorization. An approval request must still be checked against role and ownership permissions.

Deliverables

- Action request service.
- Approval workflow.
- GM review interface.
- Player request status interface.
- Audit history.
- Tests.

Agent 5 — Permission Management UI

Priority: High
Ownership: GM-facing and player-facing permission interfaces

Tasks

- [ ]Add campaign role management.
- [ ]Add player role assignment.
- [ ]Add Assistant GM permission configuration.
- [ ]Add character ownership assignment.
- [ ]Add token permission editor.
- [ ]Add note permission editor.
- [ ]Add pending action approval panel.
- [ ]Add approve and reject controls.
- [ ]Display permission-denied feedback.
- [ ]Hide unavailable actions from unauthorized users.
- [ ]Add visible ownership indicators.
- [ ]Add visible role indicators.
- [ ]Add player-facing character ownership information.
- [ ]Add confirmation dialogs for sensitive permission changes.
- [ ]Ensure the interface reflects permission changes immediately.

Suggested UI sections

1. Campaign Roles
2. Player Management
3. Character Ownership
4. Token Permissions
5. Note Permissions
6. Pending Actions
7. Assistant GM Configuration

Deliverables

- Role management UI.
- Object permission editor.
- Approval dashboard.
- Player-facing ownership indicators.
- UI tests.

Agent 6 — Permission Security and Integration Testing

Priority: Critical
Ownership: Cross-system security validation

Tasks

- [ ]Audit every character mutation pathway.
- [ ]Audit every token mutation pathway.
- [ ]Audit every note mutation pathway.
- [ ]Audit command parser mutation pathways.
- [ ]Audit campaign state mutation pathways.
- [ ]Verify permission checks occur outside the UI.
- [ ]Verify default-deny behavior.
- [ ]Test unauthorized character modification.
- [ ]Test unauthorized token movement.
- [ ]Test unauthorized note editing.
- [ ]Test role escalation attempts.
- [ ]Test ownership reassignment restrictions.
- [ ]Test Assistant GM permission boundaries.
- [ ]Test spectator read-only restrictions.
- [ ]Test action approval authorization.
- [ ]Test stale approval requests.
- [ ]Test simultaneous approval attempts.
- [ ]Test campaign switching and permission isolation.
- [ ]Verify that hidden GM-only information is not exposed to players.
- [ ]Document all security assumptions.

Deliverables

- Permission regression suite.
- Authorization audit.
- Security test report.

PART 2 — SESSION MANAGEMENT AND PERSISTENCE

4. Objectives

Improve the existing IndexedDB persistence architecture to provide reliable campaign backups, recovery, session history, and import safety.

The existing IndexedDB implementation should remain the primary persistence foundation.

The new system must support:

- Automatic periodic backup snapshots.
- Visible last-saved timestamp.
- Save-status indicator.
- Recovery from the previous successful autosave.
- Session history.
- Restoring previous campaign versions.
- Import validation with detailed error reporting.
- Warnings before overwriting existing campaigns.

The implementation must avoid unnecessary changes to the existing campaign data model.

5. Proposed Session Architecture

text

SESSION MANAGER
      |
      ├── IndexedDB Primary Storage
      |
      ├── Save Manager
      |     ├── Manual Save
      |     ├── Automatic Save
      |     └── Save Status
      |
      ├── Snapshot Manager
      |     ├── Periodic Snapshots
      |     ├── Previous Successful Snapshot
      |     └── Snapshot Retention
      |
      ├── Version History
      |     ├── History Listing
      |     ├── Version Metadata
      |     └── Restore Version
      |
      ├── Recovery Manager
      |     ├── Interrupted Save Detection
      |     ├── Autosave Recovery
      |     └── Recovery Notifications
      |
      └── Import / Export Manager
            ├── Import Validation
            ├── Error Reporting
            ├── Overwrite Confirmation
            └── Campaign Restoration


6. Agent Assignments

Agent 7 — Save Manager and Save Status

Priority: Critical
Ownership: Save lifecycle and user feedback

Tasks

- [ ]Inspect existing IndexedDB persistence implementation.
- [ ]Identify existing save and load operations.
- [ ]Centralize save status tracking.
- [ ]Implement save-state transitions.
- [ ]Track the last successful save timestamp.
- [ ]Display the last-saved timestamp.
- [ ]Implement visible save-status indicators.
- [ ]Distinguish saving, saved, failed, and pending states.
- [ ]Handle save failures.
- [ ]Prevent misleading success indicators.
- [ ]Handle overlapping save operations.
- [ ]Ensure save status updates after successful persistence.
- [ ]Support manual and automatic saves.
- [ ]Add retry behavior for recoverable failures.

Save status model

js

{
  status: "saved",
  lastSavedAt: "2026-12-20T12:00:00Z",
  pendingChanges: false,
  lastError: null
}


Required UI states

State | Display
Saving | Saving...
Saved | Saved
Unsaved changes | Unsaved changes
Save failed | Save failed
Recovery available | Recovery available

Deliverables

- Save manager.
- Save status API.
- Last-saved display.
- Save indicator.
- Tests.

Agent 8 — Automatic Backup and Snapshot Manager

Priority: Critical
Ownership: Automatic backup creation

Tasks

- [ ]Implement periodic autosave snapshots.
- [ ]Make the autosave interval configurable.
- [ ]Establish a sensible default interval.
- [ ]Capture a consistent campaign state.
- [ ]Create immutable snapshot records.
- [ ]Record snapshot creation timestamps.
- [ ]Record snapshot identifiers.
- [ ]Record snapshot version numbers.
- [ ]Record the associated campaign ID.
- [ ]Record the snapshot type.
- [ ]Distinguish automatic, manual, and pre-restore snapshots.
- [ ]Avoid generating duplicate snapshots when state has not changed.
- [ ]Ensure snapshot creation does not block normal gameplay.
- [ ]Handle interrupted snapshot creation.
- [ ]Maintain the previous successful autosave.
- [ ]Implement configurable snapshot retention.
- [ ]Clean up expired snapshots safely.
- [ ]Never delete the only known-good recovery snapshot.

Suggested snapshot model

js

{
  id: "snapshot-001",
  campaignId: "campaign-001",

  version: 1,

  type: "autosave",

  createdAt: "2026-12-20T12:00:00Z",

  status: "complete",

  metadata: {
    description: "Automatic session backup",
    source: "session-manager"
  },

  data: {}
}


Snapshot retention

Implement configurable retention policies:

- [ ]Keep the most recent successful autosaves.
- [ ]Preserve manually created snapshots.
- [ ]Preserve snapshots currently referenced by recovery records.
- [ ]Allow GM-controlled retention settings.
- [ ]Ensure cleanup never deletes an active or incomplete recovery target.

Deliverables

- Snapshot manager.
- Periodic autosave scheduler.
- Retention management.
- Snapshot tests.

Agent 9 — Recovery and Session Version History

Priority: Critical
Ownership: Recovery and restoration

Tasks

- [ ]Detect incomplete or interrupted saves.
- [ ]Identify the previous successful autosave.
- [ ]Implement recovery availability detection.
- [ ]Provide a recovery notification.
- [ ]Allow recovery from the previous successful autosave.
- [ ]Implement session version history.
- [ ]List available campaign snapshots.
- [ ]Display snapshot timestamps.
- [ ]Display snapshot types.
- [ ]Display snapshot descriptions.
- [ ]Allow the GM to inspect snapshot metadata.
- [ ]Allow restoration of a selected previous version.
- [ ]Preserve the current state before restoring.
- [ ]Create a pre-restore safety snapshot.
- [ ]Validate restored data before committing it.
- [ ]Prevent partial campaign restoration.
- [ ]Confirm successful restoration.
- [ ]Support recovery after browser refresh or unexpected termination.

Recovery workflow

text

APPLICATION START
       |
       v
CHECK PRIMARY SAVE
       |
       v
CHECK SNAPSHOT INTEGRITY
       |
       v
RECOVERY AVAILABLE?
    /        \
  YES         NO
   |           |
   v           v
NOTIFY       LOAD NORMAL
   |
   v
GM SELECTS RECOVERY
   |
   v
VALIDATE SNAPSHOT
   |
   v
CREATE SAFETY SNAPSHOT
   |
   v
RESTORE PREVIOUS SAVE
   |
   v
VERIFY RESTORATION
   |
   v
UPDATE SAVE STATUS


Session history interface

Each history entry should show:

Field | Description
Version | Snapshot version
Timestamp | Date and time
Type | Autosave, manual, or pre-restore
Description | Snapshot description
Status | Valid, invalid, or incomplete
Action | Inspect or restore

Deliverables

- Recovery manager.
- Version history API.
- Restore workflow.
- Session history UI.
- Recovery tests.

Agent 10 — Import Validation and Campaign Overwrite Protection

Priority: High
Ownership: Import safety and validation

Tasks

- [ ]Inspect existing import and export implementation.
- [ ]Define the expected import schema.
- [ ]Validate imported campaign structure.
- [ ]Validate required fields.
- [ ]Validate semantic relationships.
- [ ]Validate character records.
- [ ]Validate map and token references.
- [ ]Validate world and room references where applicable.
- [ ]Validate supported schema versions.
- [ ]Detect malformed data.
- [ ]Detect duplicate identifiers.
- [ ]Detect unsupported versions.
- [ ]Detect missing references.
- [ ]Provide detailed import error messages.
- [ ]Distinguish fatal errors from warnings.
- [ ]Validate data before modifying the active campaign.
- [ ]Detect when an imported campaign would ov

Project Tasks: Permission System Prerequisites

Project: Jumblefish VTT
File: project-tasks-permission-prereq.md
Status: Proposed
Priority: Critical
Purpose: Establish the foundational identity, campaign, authorization, and persistence models required before implementing the role permissions system.

1. Objective

Establish the foundational application models and services required to support secure, multi-user campaign management and role-based permissions.

This project is a prerequisite for project-tasks-role-permissions.md.

It must establish four core architectural concepts:

1. Identity: Who is interacting with the application?
2. Campaign: Which campaign and resources does that identity belong to?
3. Authorization: What is that identity allowed to do?
4. Persistence: How are identities, campaigns, permissions, and campaign state reliably stored?

These concepts must be designed to work together while maintaining clear separation of responsibilities.

1.1 Primary Interaction Architecture

Player interaction will take place primarily through the Discord interface.

Discord should be treated as the primary player-facing interaction channel, not simply as an optional notification integration.

The architecture should support players interacting with their campaigns through Discord commands, buttons, menus, modals, and other supported Discord interaction mechanisms.

The VTT application remains responsible for authoritative campaign state, resource management, authorization, and persistence.

The architecture must not assume that every player will have the VTT browser application open.

Architectural principles

- Discord is the primary player interaction interface.
- Discord provides the authenticated external identity.
- Jumblefish maintains its own internal identity and campaign membership records.
- Campaign state is authoritative within Jumblefish.
- Authorization is evaluated by Jumblefish, not delegated to Discord roles.
- Discord roles may provide contextual information but must not independently grant VTT permissions.
- All interactions must pass through the same application authorization and business logic.
- The VTT browser interface remains available for GM administration and other appropriate workflows.
- The system must support future interaction channels without requiring changes to core identity, campaign, or authorization models.

2. Agent Strategy

Use the orchestrated multi-agent approach established in the main implementation plan.

The orchestrator owns architectural decisions and integration.

Supporting agents should investigate and implement bounded subsystems.

2.1 Recommended Agent Assignments

Agent | Responsibility
Orchestrator | Architecture, shared contracts, integration
Agent 1 | Identity and Discord integration
Agent 2 | Campaign and membership models
Agent 3 | Authorization foundation
Agent 4 | Persistence and data integrity
QA/Security Reviewer | Independent review and testing

Agents should begin with independent repository discovery and architecture research.

Implementation must not begin until the orchestrator has established the shared data model and subsystem contracts.

The agents should not independently invent incompatible representations of users, campaigns, or permissions.

2.2 Ownership Boundaries

- Agent 1 owns identity resolution and external identity linking.
- Agent 2 owns campaign structure and membership relationships.
- Agent 3 owns authorization evaluation and security boundaries.
- Agent 4 owns durable storage and transaction infrastructure.
- The orchestrator owns shared contracts and cross-subsystem integration.
- QA/Security independently verifies the complete implementation.

Agents must coordinate when changes cross these boundaries.

3. Phase 0 — Repository Discovery

Priority: Critical

Before implementation, inspect the existing application and determine which foundational capabilities already exist.

Do not duplicate existing functionality.

Tasks

- [ ]Identify the existing application architecture.
- [ ]Identify existing user and player representations.
- [ ]Identify Discord integration and bot infrastructure.
- [ ]Identify existing authentication mechanisms.
- [ ]Identify campaign and session data structures.
- [ ]Identify how campaigns are created and loaded.
- [ ]Identify existing campaign membership relationships.
- [ ]Identify existing role and permission concepts.
- [ ]Identify IndexedDB and other persistence mechanisms.
- [ ]Identify application state management.
- [ ]Identify all current state mutation pathways.
- [ ]Identify how Discord interactions are currently processed.
- [ ]Identify existing notification and event mechanisms.
- [ ]Identify existing import/export and migration mechanisms.

Deliverables

- Architecture overview.
- Existing model inventory.
- Relevant file and module inventory.
- Discord integration assessment.
- Identity and membership assessment.
- Persistence assessment.
- Integration dependency map.
- Recommended implementation strategy.

Acceptance Criteria

The orchestrator understands the existing application architecture and has identified which models and services should be extended versus introduced.

4. Phase 1 — Identity Model

Owner: Agent 1
Priority: Critical

Establish a consistent internal identity model that connects Discord users to Jumblefish users.

Discord is the primary player interaction channel, so Discord identity resolution must be a first-class application capability.

However, internal identity must remain independent of Discord-specific implementation details.

4.1 Internal User Identity

Establish a canonical internal user representation.

Suggested conceptual model:

js

{
  id: "user-001",
  displayName: "Player Name",
  status: "active",
  createdAt: "2026-12-20T12:00:00Z",
  updatedAt: "2026-12-20T12:00:00Z",
  externalIdentities: []
}


Tasks:

- [ ]Define canonical internal user identifiers.
- [ ]Define user lifecycle states.
- [ ]Define user creation.
- [ ]Define user lookup.
- [ ]Define user updates.
- [ ]Define user deactivation.
- [ ]Define identity uniqueness requirements.
- [ ]Define display-name handling.
- [ ]Define user metadata.
- [ ]Prevent external identity collisions.
- [ ]Ensure internal identifiers remain stable.
- [ ]Document identity lifecycle.

Internal user identifiers must not depend on Discord usernames or display names.

4.2 Discord Identity Integration

Establish Discord as an external identity provider.

Suggested conceptual model:

js

{
  id: "identity-001",
  userId: "user-001",
  provider: "discord",
  providerUserId: "discord-user-id",
  username: "player",
  displayName: "Player Name",
  verifiedAt: "2026-12-20T12:00:00Z",
  status: "active"
}


Tasks:

- [ ]Define external identity records.
- [ ]Support Discord user ID mapping.
- [ ]Resolve Discord identities to internal users.
- [ ]Support first-time user registration.
- [ ]Support existing user linking.
- [ ]Prevent duplicate Discord identity associations.
- [ ]Handle Discord username changes.
- [ ]Handle Discord display-name changes.
- [ ]Handle disconnected or revoked identity links.
- [ ]Support identity unlinking where appropriate.
- [ ]Define account recovery behavior.
- [ ]Ensure identity linking requires appropriate verification.
- [ ]Never rely on Discord usernames as unique identifiers.
- [ ]Never trust user IDs supplied in unverified interaction payloads.

Use Discord's stable user identifier as the external identity key.

4.3 Discord Interaction Authentication

All Discord interactions must establish a trusted identity context.

Tasks:

- [ ]Validate Discord interaction signatures.
- [ ]Verify interaction authenticity before processing.
- [ ]Extract the authenticated Discord user ID.
- [ ]Resolve the external identity to an internal user.
- [ ]Establish a trusted application identity context.
- [ ]Reject invalid or unverifiable interactions.
- [ ]Handle missing or inactive internal identities.
- [ ]Handle revoked or unlinked identities.
- [ ]Prevent identity spoofing through command parameters.
- [ ]Ensure authorization uses the resolved internal identity.

The application must never trust a player identifier, role, or campaign membership supplied as an ordinary command parameter.

4.4 Interaction Channel Abstraction

Do not couple business logic directly to Discord interaction objects.

Establish a channel-independent interaction context.

Suggested conceptual model:

js

{
  userId: "user-001",
  channel: "discord",
  externalUserId: "discord-user-id",
  campaignId: "campaign-001",
  interactionId: "interaction-001",
  timestamp: "2026-12-20T12:00:00Z"
}


Tasks:

- [ ]Define a standard interaction context.
- [ ]Separate identity resolution from business logic.
- [ ]Separate Discord command handling from application services.
- [ ]Support future interaction channels.
- [ ]Preserve the authenticated user identity across service calls.
- [ ]Ensure application services do not depend on Discord SDK types.

Deliverables

- Internal user model.
- External identity model.
- Discord identity resolver.
- Identity linking service.
- Interaction authentication middleware.
- Standard interaction context.
- Identity lifecycle tests.

5. Phase 2 — Campaign Model

Owner: Agent 2
Priority: Critical

Establish the canonical campaign model and relationships between users, campaigns, and campaign resources.

A campaign must be a first-class application entity rather than an implicit collection of session data.

5.1 Campaign Identity

Suggested conceptual model:

js

{
  id: "campaign-001",
  name: "The Lost Mines",
  ownerUserId: "user-001",
  status: "active",
  createdAt: "2026-12-20T12:00:00Z",
  updatedAt: "2026-12-20T12:00:00Z",
  settings: {}
}


Tasks:

- [ ]Define canonical campaign identifiers.
- [ ]Define campaign creation.
- [ ]Define campaign ownership.
- [ ]Define campaign lifecycle states.
- [ ]Define campaign metadata.
- [ ]Define campaign settings.
- [ ]Define campaign lookup.
- [ ]Define campaign archival.
- [ ]Define campaign deletion.
- [ ]Define campaign restoration.
- [ ]Define campaign ownership transfer.
- [ ]Define campaign versioning.
- [ ]Establish campaign isolation boundaries.

Campaign identifiers must be stable and independent of campaign names.

5.2 Campaign Membership

Establish an explicit relationship between internal users and campaigns.

Suggested conceptual model:

js

{
  id: "membership-001",
  campaignId: "campaign-001",
  userId: "user-001",
  status: "active",
  joinedAt: "2026-12-20T12:00:00Z",
  invitedBy: "user-002",
  metadata: {}
}


Tasks:

- [ ]Define campaign membership records.
- [ ]Support multiple users per campaign.
- [ ]Support users belonging to multiple campaigns.
- [ ]Support campaign invitations.
- [ ]Support invitation acceptance.
- [ ]Support invitation expiration.
- [ ]Support membership removal.
- [ ]Support membership suspension.
- [ ]Support membership restoration.
- [ ]Prevent duplicate active memberships.
- [ ]Define campaign owner membership requirements.
- [ ]Define behavior when campaign owners leave.
- [ ]Define behavior when Discord membership changes.
- [ ]Ensure Discord server membership does not automatically grant campaign membership.

Campaign membership and campaign role assignment must remain separate concepts.

Being a member of a campaign does not automatically establish what that member can do.

5.3 Discord Guild and Channel Association

Support mapping campaigns to Discord servers and channels.

Suggested conceptual model:

js

{
  id: "association-001",
  campaignId: "campaign-001",
  provider: "discord",
  guildId: "discord-guild-id",
  channelIds: [],
  status: "active"
}


Tasks:

- [ ]Define Discord guild associations.
- [ ]Support one campaign associated with a Discord guild.
- [ ]Define whether multiple campaigns may share a guild.
- [ ]Define channel-to-campaign mappings.
- [ ]Support designated campaign channels.
- [ ]Define campaign-specific command availability.
- [ ]Support association verification.
- [ ]Support association changes.
- [ ]Handle Discord guild removal.
- [ ]Handle bot removal from a guild.
- [ ]Prevent unauthorized campaign association changes.
- [ ]Prevent cross-campaign interaction leakage.

Discord server membership should be treated as contextual information, not as an authoritative substitute for Jumblefish campaign membership.

5.4 Campaign Resource Relationships

Establish consistent relationships between campaigns and their resources.

Resources may include:

- Characters.
- Tokens.
- Maps.
- Notes.
- Inventory.
- Campaign settings.
- Session state.
- Snapshots.
- Action requests.

Tasks:

- [ ]Define campaign resource ownership.
- [ ]Define campaign resource identifiers.
- [ ]Define resource-to-campaign relationships.
- [ ]Define resource lifecycle.
- [ ]Define resource ownership separately from campaign membership.
- [ ]Define resource lookup and retrieval.
- [ ]Prevent resources from being accessed across campaigns without authorization.
- [ ]Define behavior for deleted or archived campaigns.
- [ ]Ensure resource references remain consistent during restoration and migration.

The existing context-layer schema should be used as the starting point for resource representations.

Avoid creating duplicate character, token, or campaign state models.

Deliverables

- Campaign model.
- Campaign membership model.
- Invitation model.
- Discord guild association model.
- Campaign resource relationship model.
- Campaign lifecycle service.
- Membership service.
- Campaign isolation tests.

6. Phase 3 — Authorization Foundation

Owner: Agent 3
Priority: Critical

Establish the centralized authorization infrastructure required by the subsequent role permissions project.

This phase creates the authorization framework, not the complete permission system.

The full role definitions, permission matrix, Assistant GM configuration, field-level permissions, and action approval workflows belong in project-tasks-role-permissions.md.

6.1 Authorization Context

Establish a standard authorization context.

Suggested conceptual model:

js

{
  userId: "user-001",
  campaignId: "campaign-001",
  membershipId: "membership-001",
  resourceId: "character-001",
  action: "character.update",
  channel: "discord"
}


Tasks:

- [ ]Define canonical authorization context.
- [ ]Require internal user identifiers.
- [ ]Require campaign context where applicable.
- [ ]Resolve membership from authoritative application data.
- [ ]Resolve resource ownership from authoritative application data.
- [ ]Prevent callers from supplying trusted permission information.
- [ ]Support authorization from Discord interactions.
- [ ]Support authorization from the VTT interface.
- [ ]Support authorization from internal application services.

6.2 Authorization Service

Establish a centralized authorization service.

Suggested conceptual interface:

js

can(userId, action, resource, context)

requirePermission(userId, action, resource, context)

getAuthorizationContext(userId, campaignId)


Tasks:

- [ ]Define authorization service interfaces.
- [ ]Establish a consistent authorization result format.
- [ ]Support allow and deny decisions.
- [ ]Support explicit denial reasons.
- [ ]Implement campaign membership checks.
- [ ]Implement campaign ownership checks.
- [ ]Implement resource relationship checks.
- [ ]Establish default-deny behavior.
- [ ]Prevent unauthorized resource access.
- [ ]Prevent unauthorized state mutations.
- [ ]Support future role-based policy evaluation.
- [ ]Support future object-level authorization.
- [ ]Support future field-level authorization.
- [ ]Support authorization context invalidation.
- [ ]Document authorization boundaries.

6.3 Authorization Enforcement

Authorization must be enforced by application services rather than relying on Discord or browser interfaces.

Tasks:

- [ ]Identify all application mutation entry points.
- [ ]Identify all resource read pathways.
- [ ]Establish consistent authorization middleware or service integration.
- [ ]Ensure authorization precedes sensitive reads and writes.
- [ ]Ensure all mutation pathways use centralized authorization.
- [ ]Prevent direct persistence access from bypassing authorization.
- [ ]Prevent Discord command handlers from bypassing authorization.
- [ ]Prevent browser UI controls from being treated as security boundaries.
- [ ]Ensure internal application events retain trusted identity context.
- [ ]Ensure background jobs execute under explicit system authorization contexts.

6.4 Authorization Audit Foundation

Tasks:

- [ ]Define authorization audit event structure.
- [ ]Record sensitive authorization decisions where appropriate.
- [ ]Record denied sensitive operations.
- [ ]Record administrative permission changes.
- [ ]Associate events with internal user IDs.
- [ ]Associate events with campaign IDs.
- [ ]Include timestamps.
- [ ]Avoid storing sensitive information unnecessarily.
- [ ]Define audit retention requirements.

Deliverables

- Authorization context.
- Central authorization service.
- Authorization enforcement interfaces.
- Membership and ownership checks.
- Authorization audit foundation.
- Unit and integration tests.

7. Phase 4 — Persistence Foundation

Owner: Agent 4
Priority: Critical

Establish reliable persistence for the identity, campaign, membership, and authorization models.

Inspect and extend the existing IndexedDB architecture wherever practical.

Do not introduce a second persistence system simply to accommodate these new models.

However, the architecture must distinguish between local browser persistence and any authoritative shared persistence required by the Discord-driven multiplayer model.

7.1 Persistence Architecture

Tasks:

- [ ]Document existing persistence architecture.
- [ ]Identify authoritative versus local state.
- [ ]Define persistence boundaries.
- [ ]Define entity storage interfaces.
- [ ]Define transaction boundaries.
- [ ]Define concurrency behavior.
- [ ]Define schema migration strategy.
- [ ]Define error handling.
- [ ]Define recovery behavior.
- [ ]Define data consistency requirements.

Important: IndexedDB is local to a browser. It cannot, by itself, serve as the authoritative shared database for Discord-driven multiplayer interactions.

If the existing application already has a server-side authoritative persistence mechanism, extend it.

If it does not, establish an appropriate shared persistence architecture before allowing Discord interactions to modify campaign state.

The local VTT client may continue to use IndexedDB for caching, offline functionality, and local recovery.

7.2 Identity Persistence

Tasks:

- [ ]Persist internal user records.
- [ ]Persist external identity associations.
- [ ]Enforce unique external identity mappings.
- [ ]Persist identity lifecycle changes.
- [ ]Support identity lookup by internal ID.
- [ ]Support identity lookup by external provider ID.
- [ ]Support safe identity unlinking.
- [ ]Ensure identity records survive application restarts.

7.3 Campaign Persistence

Tasks:

- [ ]Persist campaign records.
- [ ]Persist campaign ownership.
- [ ]Persist membership records.
- [ ]Persist invitations.
- [ ]Persist Discord guild associations.
- [ ]Persist campaign lifecycle changes.
- [ ]Support campaign retrieval.
- [ ]Support campaign archival and restoration.
- [ ]Ensure campaign isolation.
- [ ]Ensure membership changes are durable.

7.4 Authorization Persistence

Tasks:

- [ ]Establish permission record storage interfaces.
- [ ]Support future role definitions.
- [ ]Support campaign-specific role assignments.
- [ ]Support permission configuration.
- [ ]Support permission changes.
- [ ]Support permission versioning or invalidation.
- [ ]Support authorization audit records.
- [ ]Ensure stale permission data cannot silently authorize operations.

The initial implementation should establish the infrastructure without prematurely implementing the full role-permission matrix.

7.5 Transaction and Consistency Requirements

Tasks:

- [ ]Establish atomic identity linking.
- [ ]Establish atomic campaign membership changes.
- [ ]Establish atomic campaign ownership transfers.
- [ ]Establish consistent permission updates.
- [ ]Handle concurrent membership changes.
- [ ]Handle concurrent campaign updates.
- [ ]Prevent partially persisted operations.
- [ ]Support idempotent Discord interaction processing.
- [ ]Define duplicate interaction handling.
- [ ]Define retry behavior.
- [ ]Define conflict detection.
- [ ]Define data integrity validation.

Discord interactions may be retried or delivered under failure conditions. Processing must not result in duplicate campaign mutations.

Deliverables

- Persistence interfaces.
- Identity persistence.
- Campaign persistence.
- Membership persistence.
- Authorization persistence foundation.
- Transaction and consistency mechanisms.
- Migration support.
- Persistence tests.

8. Phase 5 — Discord Interaction Infrastructure

Shared ownership: Agent 1 and orchestrator
Priority: Critical

Establish the infrastructure through which players interact with Jumblefish.

Discord should be treated as an interaction channel into application services, not as a separate implementation of campaign business logic.

8.1 Interaction Architecture

Establish a consistent processing pipeline:

text

Discord Interaction
        |
        v
Signature Validation
        |
        v
Identity Resolution
        |
        v
Campaign Resolution
        |
        v
Membership Validation
        |
        v
Authorization Service
        |
        v
Application Service
        |
        v
Persistence
        |
        v
Discord Response


Every interaction that reads or modifies protected campaign information must pass through the appropriate stages.

8.2 Interaction Handling

Tasks:

- [ ]Establish Discord interaction routing.
- [ ]Establish command registration conventions.
- [ ]Support slash commands.
- [ ]Support buttons and component interactions.
- [ ]Support select menus.
- [ ]Support modals.
- [ ]Establish common interaction context.
- [ ]Establish standard response handling.
- [ ]Establish error handling.
- [ ]Establish interaction timeout handling.
- [ ]Support deferred responses where appropriate.
- [ ]Support ephemeral responses where appropriate.
- [ ]Prevent duplicate processing.
- [ ]Prevent unauthorized interaction execution.
- [ ]Support campaign-specific command routing.

8.3 Campaign Resolution

Tasks:

- [ ]Resolve the campaign associated with the Discord interaction.
- [ ]Support explicit campaign selection when necessary.
- [ ]Support designated Discord channel mappings.
- [ ]Validate campaign membership.
- [ ]Handle users belonging to multiple campaigns.
- [ ]Handle missing campaign associations.
- [ ]Handle ambiguous campaign context.
- [ ]Never assume the Discord guild uniquely identifies a campaign.
- [ ]Prevent access to another campaign through manipulated command parameters.

8.4 Interaction Channel Independence

The Discord implementation must call shared application services.

For example:

text

Discord Command Handler
        |
        v
Application Service
        |
        +---- Authorization
        |
        +---- Campaign Model
        |
        +---- Persistence


The browser interface should use the same underlying application services and authorization mechanisms wherever applicable.

Do not implement separate Discord-only permission rules.

Deliverables

- Discord interaction infrastructure.
- Interaction routing.
- Identity resolution integration.
- Campaign resolution integration.
- Authorization integration.
- Common response handling.
- Idempotency handling.
- Integration tests.

9. Phase 6 — Integration and Validation

Owner: Orchestrator
Priority: Critical

Integrate the foundational models and services.

9.1 Integration Tasks

- [ ]Integrate identity and campaign models.
- [ ]Integrate campaign membership and identity resolution.
- [ ]Integrate Discord guild associations.
- [ ]Integrate authorization context.
- [ ]Integrate centralized authorization.
- [ ]Integrate persistence services.
- [ ]Integrate Discord interaction processing.
- [ ]Verify campaign resource relationships.
- [ ]Verify identity resolution across interaction pathways.
- [ ]Verify consistent user identity throughout application services.
- [ ]Verify shared campaign state is authoritative.
- [ ]Verify local IndexedDB caching does not become an authorization bypass.

9.2 End-to-End Scenarios

Verify the following scenarios:

Scenario A — New Player

1. A new player interacts with the Discord bot.
2. The interaction identity is validated.
3. An internal user identity is created or resolved.
4. The player receives or accepts a campaign invitation.
5. Campaign membership is established.
6. The membership is persisted.
7. The player can subsequently resolve their campaign context.

Scenario B — Existing Player

1. An existing player interacts through Discord.
2. Discord identity resolves to the correct internal user.
3. The player belongs to multiple campaigns.
4. The application resolves the intended campaign.
5. Membership is verified.
6. The application establishes the correct authorization context.

Scenario C — Unauthorized Player

1. A Discord user attempts to access a campaign.
2. The user's identity is validated.
3. Campaign membership is checked.
4. Access is denied when membership is absent.
5. No protected campaign information is disclosed.
6. The denial is handled consistently.

Scenario D — Campaign Association Change

1. An authorized administrator changes a campaign's Discord association.
2. The change is authorized.
3. The change is persisted.
4. Subsequent interactions resolve the new association.
5. Old associations no longer grant access.

Scenario E — Discord Unavailable

1. Discord becomes temporarily unavailable.
2. Existing campaign state remains intact.
3. The persistence system remains consistent.
4. Discord interactions are safely rejected or retried as appropriate.
5. No duplicate mutations occur when interactions resume.

Scenario F — Concurrent Interactions

1. Multiple players interact with the same campaign.
2. Each interaction resolves the correct identity.
3. Each interaction resolves the correct campaign.
4. Authorization is evaluated independently.
5. Concurrent state changes do not corrupt campaign data.

10. Phase 7 — Independent Security Review

Owner: QA/Security Reviewer
Priority: Critical

The reviewer must independently inspect implementation and verify security properties.

Identity Security

- [ ]Verify Discord interaction signatures.
- [ ]Test identity spoofing.
- [ ]Test duplicate external identity associations.
- [ ]Test identity linking and unlinking.
- [ ]Test revoked identities.
- [ ]Test inactive users.
- [ ]Verify usernames are not treated as identity keys.
- [ ]Verify trusted identity context cannot be overridden by command parameters.

Campaign Security

- [ ]Test cross-campaign access.
- [ ]Test unauthorized membership creation.
- [ ]Test invitation misuse.
- [ ]Test campaign ownership changes.
- [ ]Test Discord guild association changes.
- [ ]Verify guild membership does not automatically grant campaign membership.
- [ ]Verify resource-to-campaign isolation.

Authorization Security

- [ ]Verify centralized authorization is used.
- [ ]Test missing authorization context.
- [ ]Test missing campaign membership.
- [ ]Test invalid resource ownership.
- [ ]Verify default-deny behavior.
- [ ]Verify authorization cannot be bypassed through Discord handlers.
- [ ]Verify authorization cannot be bypassed through browser UI.
- [ ]Verify internal services preserve trusted identity context.

Persistence Security

- [ ]Test concurrent writes.
- [ ]Test partial failures.
- [ ]Test interrupted operations.
- [ ]Test duplicate Discord interactions.
- [ ]Test identity mapping integrity.
- [ ]Test campaign isolation.
- [ ]Test recovery from failed transactions.
- [ ]Verify local storage cannot override authoritative identity or permissions.

Deliverables

- Independent security review.
- Integration test report.
- Identified vulnerabilities.
- Defect severity assessment.
- Final acceptance recommendation.

11. Definition of Done

This prerequisite project is complete when:

- [ ]Canonical internal user identity exists.
- [ ]Discord identity resolves reliably to internal identity.
- [ ]Discord interaction authentication is established.
- [ ]Canonical campaign model exists.
- [ ]Campaign membership model exists.
- [ ]Campaign ownership is established.
- [ ]Discord guild and channel associations are supported.
- [ ]Campaign resources have consistent relationships.
- [ ]Centralized authorization infrastructure exists.
- [ ]Authorization context is established consistently.
- [ ]Authorization enforcement boundaries are established.
- [ ]Identity persistence works.
- [ ]Campaign persistence works.
- [ ]Membership persistence works.
- [ ]Authorization persistence infrastructure exists.
- [ ]Shared authoritative persistence is established.
- [ ]Discord interaction infrastructure uses shared application services.
- [ ]Duplicate interaction processing is handled safely.
- [ ]Cross-campaign isolation is verified.
- [ ]Required tests pass.
- [ ]Independent security review is complete.
- [ ]Architecture documentation is updated.

12. Handoff to Role Permissions Project

Once this prerequisite project is complete, project-tasks-role-permissions.md can proceed using the established models and services.

The following interfaces and models must be available.

Prerequisite | Consumed by Role Permissions
Internal user identity | Identifying users
Discord identity mapping | Resolving player identity
Campaign model | Establishing permission scope
Campaign membership | Establishing eligible campaign participants
Campaign ownership | Establishing administrative ownership
Resource relationships | Identifying protected resources
Authorization context | Evaluating permissions
Authorization service | Enforcing permission decisions
Persistence interfaces | Storing role and permission configuration
Discord interaction infrastructure | Enforcing permissions for player interactions

The role permissions implementation should not recreate these capabilities.

It should extend the authorization foundation with:

- GM, Assistant GM, Player, and Spectator roles.
- Role-to-permission mappings.
- Campaign-specific role assignments.
- Character ownership.
- Field-level permissions.
- Token permissions.
- Note permissions.
- Action approval workflows.
- Permission management interfaces.
- Permission auditing.

13. Architectural Rules

These rules apply to all subsequent Jumblefish development.

1. Internal identity is authoritative. Discord provides an external identity, not the application's user model.
2. Campaign membership is explicit. Belonging to a Discord server does not automatically establish campaign membership.
3. Campaign ownership and campaign membership are distinct. Ownership is a relationship with additional administrative significance.
4. Authorization is centralized. Discord commands, browser interactions, and internal services must use the same authorization framework.
5. Discord is the primary player interface. Core application services must support Discord-driven workflows without requiring players to operate the VTT browser application.
6. Campaign state is authoritative in Jumblefish. Discord messages and interaction state must not become the authoritative source of campaign data.
7. Persistence is shared and durable. IndexedDB may provide local caching and recovery, but cannot independently provide authoritative multiplayer state across browsers and Discord.
8. Business logic is channel-independent. Discord-specific handling belongs in the interaction layer, not in campaign or permission services.
9. No implicit trust. Every protected operation must resolve identity, campaign context, and authorization from trusted application data.
10. Future extensibility. Additional interaction channels should be possible without redesigning identity, campaign, authorization, or persistence models.

14. Final Orchestrator Instructions

Treat this document as the authoritative prerequisite specification for the role permissions implementation.

The goal is not to build the complete permission system here.

The goal is to establish the foundational infrastructure so that role permissions can be implemented cleanly without redesigning identity, campaign membership, authorization, or persistence halfway through development.

Prioritize understanding and extending the existing repository over introducing unnecessary new architecture.

Do not allow agents to independently implement competing identity, campaign, or authorization models.

Establish shared contracts first, integrate incrementally, and require independent verification.

Primary success criterion: Jumblefish has a reliable internal identity system, explicit campaign and membership models, centralized authorization infrastructure, and durable shared persistence, with Discord serving as the primary player interaction interface.

One particularly important design decision: don't make Discord the database or the permission authority. Discord is the primary interaction interface; Jumblefish is the authority.
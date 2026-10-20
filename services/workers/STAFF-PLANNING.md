# Persisted staff planning composition

`createStaffPlanningComposition({db,adminDb,proposeDelegations,observeSources})`
returns `planTask({organizationId,taskRef})` and `routineActivities` with
`observeAuthorized` / `recordSourceFindings`. The tenant database must have the
existing task, workforce, source-control, billing and routine migrations. The
separate admin database needs its existing publication/evidence migration.

Planning authority is a `registry:templates` published release with independent,
unexpired `templates` evidence and body:

```js
{
 purpose:'staff-planning-policy', version:'1', tenantIds:['tenant-uuid'],
 actorId:'member-uuid', approved:true,
 taskRef:'task-uuid', // or routineId:'routine-uuid', routineRevision:1
 budgetLimit:3, maxDurationMs:60000, allowedTools:['catalog.read'],
 sourceRefs:[{id:'source-grant-uuid',revision:1,contentHash:'sha256-hex'}],
 draftProposals:true, // required only for routine review drafts
 evidence:[{id:'independent-evidence-id'}]
}
```

No such release is seeded or automatically approved. Duplicate matching releases
hold planning. Task principals come from the stored task actor and current SQL
membership and paid entitlement. Source grants are tenant scoped and bound to the
published revision and stored content hash. Provider context includes their real
stored content. Routine approvals bind the exact current routine revision.

The existing active tenant staff policy, published staff template and individual
staff bounds remain necessary. Contract budgets, tools, deadlines and evidence
intersect those bounds with the reviewed planning release. The planner rechecks
all authority after provider I/O and before inserting delegations. Routine output
is a review draft with external writes disabled; approval and dispatch are not
performed by this composition.

Provider functions are server-owned I/O dependencies. Deployments must compose
metered provider routing for live model spend; the published planning budget here
bounds delegation contracts and is not a model-spend reservation. No provider
function means no source observations or a waiting-provider task receipt after
current authority has been checked.

Targeted verification: `node --test services/workers/staff-planning-composition.test.mjs`.
The SQL fixtures run PostgreSQL semantics in PGlite, not hosted deployment proof.

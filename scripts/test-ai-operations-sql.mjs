import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const task = "33333333-3333-4333-8333-333333333333";
const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261224144903_growth_ai_operations.sql",
    import.meta.url,
  ),
  "utf8",
);
test("mission lifecycle, access, stale revisions and append-only history", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;create schema gaas_security;
      create table auth.users(id uuid primary key);insert into auth.users values ('${owner}'),('${other}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
      create function gaas_security.is_approved_member() returns boolean language sql stable as $$select auth.uid() in ('${owner}'::uuid,'${other}'::uuid)$$;
      create function public.gaas_can_edit_work() returns boolean language sql stable as $$select gaas_security.is_approved_member()$$;
      create function public.gaas_vault_is_admin() returns boolean language sql stable as $$select false$$;
      grant usage on schema auth,gaas_security to authenticated,service_role,anon;
      create table public.growth_development_tasks(id uuid primary key,status text);
      insert into public.growth_development_tasks values('${task}','backlog');`);
    await db.exec(migration);
    const role = async (r, sub = "") => {
      await db.exec("reset role");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",
        [sub, r],
      );
      await db.exec("set role " + r);
    };
    const create = async () =>
      (
        await db.query(
          "select * from growth_ai_create_mission($1,'Synthetic mission','Objective','crm','codex')",
          [task],
        )
      ).rows[0];
    const action = async (m, kind, body = {}) =>
      (
        await db.query("select * from growth_ai_operator_action($1,$2,$3,$4)", [
          m.id,
          m.revision,
          kind,
          JSON.stringify(body),
        ])
      ).rows[0];
    const checkpoint = async (m, stage, status, body = {}) =>
      (
        await db.query(
          "select * from growth_ai_checkpoint($1,$2,$3,$4,$5,$6)",
          [
            m.id,
            m.revision,
            m.executor,
            stage,
            status,
            JSON.stringify({
              summary: "Checkpoint",
              skill: "gaas-grilling",
              skill_version: "1.1.0",
              session_id: "test-session",
              ...body,
            }),
          ],
        )
      ).rows[0];
    await role("authenticated", owner);
    let m = await create();
    assert.equal(m.status, "queued");
    assert.equal(m.revision, 1);
    await assert.rejects(
      db.query("update public.growth_ai_missions set revision=20 where id=$1", [
        m.id,
      ]),
      /permission denied/,
    );
    await assert.rejects(
      checkpoint(m, "decide", "decision", {
        question: "Q",
        recommendation: "A",
      }),
      /permission denied/,
    );
    await role("service_role");
    m = await checkpoint(m, "decide", "decision", {
      question: "Q",
      recommendation: "A",
      options: ["A", "B"],
    });
    assert.equal(m.status, "decision");
    assert.equal(m.revision, 2);
    await assert.rejects(
      checkpoint(m, "plan", "active"),
      /ai_invalid_transition/,
    );
    await role("authenticated", other);
    await assert.rejects(
      action(m, "decision", { decision: "A" }),
      /ai_access_denied/,
    );
    await role("authenticated", owner);
    await assert.rejects(
      action({ ...m, revision: 1 }, "decision", { decision: "A" }),
      /ai_revision_conflict/,
    );
    m = await action(m, "decision", { decision: "A" });
    assert.equal(m.stage, "plan");
    assert.equal(m.status, "queued");
    m = await action(m, "handoff", { executor: "claude" });
    assert.equal(m.executor, "claude");
    assert.equal(m.status, "queued");
    await role("service_role");
    await assert.rejects(
      checkpoint({ ...m, executor: "codex" }, "verify", "review", {
        evidence: "test",
      }),
      /ai_invalid_transition/,
    );
    await assert.rejects(
      checkpoint(m, "verify", "review"),
      /ai_review_evidence_required/,
    );
    m = await checkpoint(m, "verify", "review", { evidence: "local test" });
    await role("authenticated", owner);
    m = await action(m, "decision", { decision: "accept" });
    assert.equal(m.status, "completed");
    assert.equal(m.stage, "learn");
    const events = (
      await db.query(
        "select revision,kind from growth_ai_mission_events where mission_id=$1 order by revision",
        [m.id],
      )
    ).rows;
    assert.deepEqual(
      events.map((e) => e.kind),
      [
        "created",
        "checkpoint",
        "decision",
        "handoff",
        "checkpoint",
        "decision",
      ],
    );
    await assert.rejects(
      db.query("delete from growth_ai_mission_events where mission_id=$1", [
        m.id,
      ]),
      /permission denied/,
    );
    await role("anon");
    await assert.rejects(
      db.query("select * from growth_ai_missions"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

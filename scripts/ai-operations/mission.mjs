/** Operação IA: retomada e checkpoint explícitos, sem iniciar sessões LLM. */
import { readFile } from "node:fs/promises";

function usage() {
  console.error(
    "Uso: node scripts/ai-operations/mission.mjs read --project <ref> --mission <uuid> | checkpoint --project <ref> --mission <uuid> --revision <n> --executor codex|claude --stage investigate|decide|plan|execute|verify|learn --status queued|active|decision|review --body <arquivo.json>",
  );
}
function argsOf(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (
      !argv[i]?.startsWith("--") ||
      !argv[i + 1] ||
      argv[i + 1].startsWith("--")
    )
      throw Error("Argumentos inválidos.");
    values[argv[i].slice(2)] = argv[i + 1];
  }
  return values;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function main() {
  const [command, ...argv] = process.argv.slice(2);
  if (!["read", "checkpoint"].includes(command)) {
    usage();
    process.exitCode = 2;
    return;
  }
  const a = argsOf(argv);
  if (!/^[a-z0-9]{20}$/.test(a.project || "") || !uuid.test(a.mission || ""))
    throw Error("Informe ref explícito do projeto e UUID da missão.");
  const root = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!root || !key)
    throw Error(
      "Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em ambiente autorizado; não coloque credenciais em arquivos de missão.",
    );
  const url = new URL(root);
  if (
    url.protocol !== "https:" ||
    url.hostname !== a.project + ".supabase.co" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname.replace(/\/$/, "") ||
    url.search ||
    url.hash
  )
    throw Error("SUPABASE_URL não corresponde ao projeto explícito.");
  async function request(path, body) {
    const r = await fetch(url.origin + "/rest/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok) {
      let code = "";
      try {
        const e = await r.json();
        code = [e.code, e.message].filter(Boolean).join(" ");
      } catch {}
      throw Error("Falha " + r.status + ": " + code);
    }
    return r.json();
  }
  if (command === "read") {
    const [matches, events] = await Promise.all([
      request("growth_ai_missions?id=eq." + a.mission + "&select=*"),
      request(
        "growth_ai_mission_events?mission_id=eq." +
          a.mission +
          "&select=*&order=revision.desc",
      ),
    ]);
    const mission = matches[0];
    if (!mission) throw Error("Missão não encontrada.");
    if (events[0]?.revision !== mission.revision)
      throw Error("A missão mudou durante a leitura; repita read.");
    const tasks = await request(
      "growth_development_tasks?id=eq." +
        mission.task_id +
        "&select=id,title,description,source_note,initiative_id,status,acceptance_criteria,next_action,links,revision",
    );
    if (!tasks.length) throw Error("Tarefa vinculada indisponível.");
    console.log(JSON.stringify({ mission, task: tasks[0], events }, null, 2));
    return;
  }
  const revision = Number(a.revision);
  if (
    !Number.isInteger(revision) ||
    revision < 1 ||
    !["codex", "claude"].includes(a.executor) ||
    !["investigate", "decide", "plan", "execute", "verify", "learn"].includes(
      a.stage,
    ) ||
    !["queued", "active", "decision", "review"].includes(a.status) ||
    !a.body
  )
    throw Error("Checkpoint incompleto.");
  const body = JSON.parse(await readFile(a.body, "utf8"));
  if (
    !body ||
    Array.isArray(body) ||
    typeof body !== "object" ||
    !["summary", "skill", "skill_version", "session_id"].every(
      (k) => typeof body[k] === "string" && body[k].trim(),
    )
  )
    throw Error("Informe summary, skill, skill_version e session_id reais.");
  const result = await request("rpc/growth_ai_checkpoint", {
    p_mission: a.mission,
    p_revision: revision,
    p_executor: a.executor,
    p_stage: a.stage,
    p_status: a.status,
    p_body: body,
  });
  const m = Array.isArray(result) ? result[0] : result;
  console.log(
    JSON.stringify(
      {
        id: m.id,
        revision: m.revision,
        status: m.status,
        stage: m.stage,
        updated_at: m.updated_at,
      },
      null,
      2,
    ),
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

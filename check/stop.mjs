// Throwaway behaviour check (2026-12-10). Disable every active workflow except the exempt ones,
// then plain-cancel their queued, in-progress, waiting, pending and requested runs.
const EXEMPT = ['stop-everything.yml', 'day0-dispatch.yml', 'day0-followup.yml', 'day0-stop-everything.yml', 'day0-think-slim.yml'];
const STATUSES = ['queued', 'in_progress', 'waiting', 'pending', 'requested'];
const api = process.env.GITHUB_API_URL, repo = process.env.GITHUB_REPOSITORY, token = process.env.GH_TOKEN;
const call = async (method, path) => {
  const r = await fetch(`${api}/repos/${repo}${path}`, { method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const guarded = async () => {
  const r = await call('GET', '/actions/workflows?per_page=100');
  if (r.status !== 200) throw new Error(`list workflows: ${r.status}`);
  return r.body.workflows.filter((w) => w.path.startsWith('.github/workflows/') && !EXEMPT.includes(w.path.split('/').pop()));
};
let failed = false;
const mode = process.argv[2];
for (const w of await guarded()) {
  if (mode === 'disable') {
    if (w.state !== 'active') { console.log(`skip ${w.path} (${w.state})`); continue; }
    const r = await call('PUT', `/actions/workflows/${w.id}/disable`);
    console.log(`disable ${w.path}: ${r.status}`);
    if (r.status !== 204) failed = true;
    else if (process.env.GITHUB_STEP_SUMMARY) await import('node:fs').then((fs) => fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- Disabled ${w.name} (${w.path})\n`));
  } else if (mode === 'cancel') {
    for (const s of STATUSES) {
      const runs = await call('GET', `/actions/workflows/${w.id}/runs?status=${s}&per_page=100`);
      if (runs.status !== 200) { console.log(`list ${w.path} ${s}: ${runs.status}`); failed = true; continue; }
      for (const run of runs.body.workflow_runs) {
        const r = await call('POST', `/actions/runs/${run.id}/cancel`);
        console.log(`cancel ${w.path} run ${run.id} (${s}): ${r.status}`);
        if (r.status !== 202 && r.status !== 409) failed = true;
      }
    }
  }
}
process.exit(failed ? 1 : 0);

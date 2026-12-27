/**
 * Spec scenario 4: many parallel dispatcher requests fight for ONE ambulance.
 * Exactly one must succeed (201); all others must get 409; the DB must end with one live dispatch.
 *
 *   BASE_URL=http://localhost:5000/api/v1 ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *   DISPATCHER_EMAIL=... DISPATCHER_PASSWORD=... npm run test:concurrency
 *
 * Needs at least one AVAILABLE ambulance with a driver. Auto-assign is switched off for the run and restored.
 * (The public create endpoint is rate-limited to 5/10 min per IP, so the script creates just two requests.)
 */
const BASE = process.env.BASE_URL ?? "http://localhost:5000/api/v1";
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };

async function api(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const login = async (email: string, password: string) => (await api("POST", "/auth/login", { email, password })).json.data.accessToken as string;

async function main() {
  const admin = await login(need("ADMIN_EMAIL"), need("ADMIN_PASSWORD"));
  const disp = await login(need("DISPATCHER_EMAIL"), need("DISPATCHER_PASSWORD"));
  await api("PATCH", "/admin/settings", { autoAssignEnabled: false }, admin);
  try {
    const types = (await api("GET", "/emergencies/types")).json.data as { id: string; name: string }[];
    const typeId = types.find((t) => /fracture/i.test(t.name))?.id ?? types[0].id;
    const mk = async (phone: string) => {
      const r = await api("POST", "/emergencies", { callerName: "Concurrency Test", callerPhone: phone, emergencyTypeId: typeId, latitude: 22.34, longitude: 91.83 });
      if (r.status >= 300) throw new Error(`create failed: ${JSON.stringify(r.json)}`);
      return r.json.data.trackingCode as string;
    };
    const codes = [await mk("01788880001"), await mk("01788880002")];
    const reqs = (await api("GET", "/emergencies?status=REQUESTED&limit=50", undefined, disp)).json.data as { id: string; trackingCode: string }[];
    const ids = codes.map((c) => reqs.find((r) => r.trackingCode === c)!.id);
    const cand = (await api("GET", `/dispatch/${ids[0]}/candidates?limit=1`, undefined, disp)).json.data as { ambulanceId: string }[];
    if (!cand.length) throw new Error("No AVAILABLE ambulance with a driver to fight over");

    const N = 20;
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) => api("POST", `/dispatch/${ids[i % 2]}/assign`, { ambulanceId: cand[0].ambulanceId }, disp)),
    );
    const tally = results.reduce<Record<number, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
    console.log("status codes:", tally);
    const ok = tally[201] === 1 && tally[409] === N - 1;
    console.log(ok ? "PASS: exactly one dispatch won" : "FAIL: race condition!");
    for (const id of ids) await api("PATCH", `/emergencies/${id}/cancel`, { reason: "concurrency test cleanup" }, disp);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await api("PATCH", "/admin/settings", { autoAssignEnabled: true }, admin);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });

import fs from "node:fs";
import { execFileSync } from "node:child_process";

const V = "/workspace/video";
const D = JSON.parse(fs.readFileSync(`${V}/scenes.json`, "utf8"));
const msg = (id) => D.outbox.find((m) => m.appointment_id === id)?.message ?? "";
const flag = (id) => D.state.flags[id]?.detail ?? "";
const evals = D.evals.rows;

const CSS = `
*{box-sizing:border-box;margin:0}
body{width:1280px;height:720px;background:#070b16;color:#e9eefb;font-family:"Noto Kufi Arabic","DejaVu Sans",sans-serif;padding:54px 64px;display:flex;flex-direction:column;justify-content:center;direction:rtl}
h1{font-size:64px;line-height:1.25;font-weight:700}
h2{font-size:40px;margin-bottom:22px;font-weight:600}
p,li{font-size:26px;line-height:1.7;color:#c6d2ea}
.ltr{direction:ltr;text-align:left;font-family:"DejaVu Sans Mono",monospace}
.mono{font-family:"DejaVu Sans Mono",monospace;font-size:17px;line-height:1.6;color:#9ff0c8;white-space:pre-wrap;unicode-bidi:plaintext}
.card{background:#101a2e;border:1px solid #22304d;border-radius:18px;padding:26px 30px;margin-top:18px}
.tag{display:inline-block;font-size:20px;color:#7fe3b0;border:1px solid #2b4a3c;background:#0e2119;border-radius:999px;padding:6px 16px;margin-bottom:18px}
.ok{color:#6ee7a8}.bad{color:#ff8b8b}.dim{color:#7d8aa5}.big{font-size:34px}
.row{display:flex;gap:24px;margin-top:14px}
.col{flex:1}
table{border-collapse:collapse;width:100%;font-size:20px}
th,td{text-align:right;padding:7px 10px;border-bottom:1px solid #1e2a42}
th{color:#8fa2c4;font-weight:600}
.pass{color:#6ee7a8}.fail{color:#ff8b8b}
.sub{font-size:20px;color:#7d8aa5;margin-top:16px;direction:ltr;text-align:right;font-family:"DejaVu Sans",sans-serif}
`;

const scenes = [
  { n: "01-title", dur: 7, html: `<div class="tag">Future AGI Hacks · Track 01 · Problem 01</div>
    <h1>استقبال</h1>
    <p class="big">مساعد استقبال عيادة بيخلّص قائمة متابعة اليوم كاملة —<br/>وبيسأل الاستقبال قبل أي رسالة، ومبيكتبش رقم مش في الملف.</p>
    <p class="sub">Estekbal — an Arabic-first clinic front desk agent that finishes the day's follow-up list.</p>` },
  { n: "02-job", dur: 11, html: `<h2>الشغلانة: قائمة كل صباح</h2>
    <ul style="list-style:none;padding:0">
      <li>• مين لسه ما أكّدش ميعاده النهاردة</li>
      <li>• مين عليه مبلغ متبقي من زيارة سابقة</li>
      <li>• مين ممنوع نكلّمه (طلب عدم المراسلة، أو مفيش رقم في الملف)</li>
      <li>• وأنهي ملفات ناقصة أصلاً</li>
    </ul>
    <p class="sub">60–90 minutes of copy-paste every morning, and the first thing dropped on a busy day.</p>` },
  { n: "03-run", dur: 14, html: `<h2>تشغيل حقيقي — <span class="ltr">npm run demo</span></h2>
    <div class="card mono">[tool] list_today            → 7 appointments
[tool] get_appointment A-2031  → 16:30 · ليزر · 900 outstanding
[tool] draft_followup A-2031   → confirm_plus_payment
[approval] reception           → y
[tool] send_followup A-2031    → sent=true guard=passed
[tool] get_appointment A-2033  → phone: null
[tool] flag_for_reception      → phone_missing
...
خلصت القائمة: ٣ رسائل · ٣ حالات محتاجة تدخل · ٢ متخطي</div>
    <p class="sub">Every step is a tool call on the clinic's own records. No model key needed to run it.</p>` },
  { n: "04-message", dur: 12, html: `<h2>رسالة واحدة، من الحقول بس</h2>
    <div class="card"><p style="font-size:27px">${msg("A-2031")}</p></div>
    <div class="card mono">guard · times     [16:30] ⊂ record  ✓
guard · amounts   [900] ⊂ record    ✓
guard · recipient سارة = patient     ✓
guard · others    none              ✓
result → passed</div>
    <p class="sub">Approved by reception before it left. The guard re-checked it after approval.</p>` },
  { n: "05-guard", dur: 13, html: `<h2 class="bad">لما الموديل يخترع وقت</h2>
    <div class="card"><p style="font-size:25px">${msg("A-2031").replace("٤:٣٠ م", "٣:٣٠ م").replace("٩٠٠ جنيه", "١٢٠٠ جنيه")}</p></div>
    <div class="card mono bad">sent: false · blocked: true
violation 1: time_not_in_record   "3:30 م"
violation 2: amount_not_in_record "1200 جنيه"
→ لم تُرسل · الحجز على قائمة الاستقبال</div>
    <p class="sub">A tampering planner is scripted to send a wrong time and an invented amount. Nothing leaves.</p>` },
  { n: "06-missing", dur: 12, html: `<h2>البيانات الناقصة: بتقال، مش بتتخمّن</h2>
    <div class="card"><p class="dim" style="font-size:22px">A-2033 · منى فتحي · ٦:٠٠ م · متابعة حساسية</p>
      <p class="bad">${flag("A-2033")}</p></div>
    <div class="card"><p class="dim" style="font-size:22px">A-2035 · هالة منصور · ٧:٣٠ م · كشف</p>
      <p>${msg("A-2035")}</p>
      <p class="bad" style="font-size:21px">${flag("A-2035")}</p></div>
    <p class="sub">No phone → no message. No price → confirmation without an amount, and the gap goes to reception.</p>` },
  { n: "07-resume", dur: 11, html: `<h2>اتوقف في النص، وكمّل</h2>
    <div class="card mono">$ npm run demo -- --crash-after 2
→ process died after message 2 (exit 9)

$ npm run demo
→ resumed from A-2036 · 3 messages · no duplicates</div>
    <div class="card"><p>الحصيلة بعد الاستكمال: <span class="ok">٣ رسائل</span> · <span class="bad">٣ حالات محتاجة تدخل</span> · ٢ متخطي</p></div>
    <p class="sub">The judges' test: hand it a new task, stop it halfway, it still finishes.</p>` },
  { n: "08-evals", dur: 15, html: `<h2>Evals — ${D.evals.passed}/${D.evals.cases} · mean score ${D.evals.meanScore}</h2>
    <table>${evals.map((r, i) => `<tr><td>${i + 1}</td><td>${r.case}</td><td class="${r.passed ? "pass" : "fail"}">${r.score.toFixed(2)}</td></tr>`).join("")}</table>
    <p class="sub">npm run evals — a clinic file it has never seen, a tampering planner, a crash, a refusal.</p>` },
  ...(fs.existsSync(`${V}/../fagi-clinic/docs/trace.png`) ? [{ n: "09-trace", dur: 10, img: "/workspace/fagi-clinic/docs/trace.png", html: `<h2>Future AGI trace</h2><img src="file:///workspace/fagi-clinic/docs/trace.png" style="width:100%;border-radius:14px;border:1px solid #22304d"/>` }] : []),
  { n: "10-close", dur: 9, html: `<h1 style="font-size:52px">استقبال</h1>
    <p class="big">الوكيل بيعمل الشغل، والاستقبال بيوافق، والسجل هو الحقيقة.</p>
    <div class="card mono">github.com/Mohamed-Elfardy/estekbal-clinic-frontdesk
Node 22 · Future AGI Omega · traceAI · record guard
track 01 · problem 01</div>
    <p class="sub">The agent does the work, the receptionist approves, the record is the truth.</p>` },
];

const ff = [];
for (const s of scenes) {
  const html = `<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><style>${CSS}</style><body>${s.html}</body></html>`;
  fs.writeFileSync(`${V}/frames/${s.n}.html`, html);
  const png = `${V}/frames/${s.n}.png`;
  execFileSync("google-chrome-stable", ["--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--window-size=1280,720", "--force-device-scale-factor=1", `--screenshot=${png}`, `file://${V}/frames/${s.n}.html`], { stdio: "ignore" });
  ff.push(`file '${png}'`, `duration ${s.dur}`);
  console.log("rendered", s.n);
}
fs.writeFileSync(`${V}/frames/list.txt`, ff.join("\n") + `\nfile '${V}/frames/${scenes.at(-1).n}.png'\n`);
execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", `${V}/frames/list.txt`, "-fps_mode", "cfr",
  "-pix_fmt", "yuv420p", "-c:v", "libx264", "-r", "25", `${V}/estekbal-demo.mp4`], { stdio: "inherit" });
console.log("video:", `${V}/estekbal-demo.mp4`);

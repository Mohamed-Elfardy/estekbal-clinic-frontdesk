import readline from "node:readline/promises";

/**
 * The human in the loop. In the demo this is a real person at the terminal;
 * in production it is the clinic's reception inbox. Either way the decision is
 * recorded with a reviewer id, and a refusal never sends anything.
 */
export function createReviewer({ mode = "auto", out = process.stdout } = {}) {
  if (mode === "auto") {
    return async () => ({ approved: true, reviewerId: "reception-demo" });
  }
  if (mode === "reject") {
    return async () => ({ approved: false, reason: "الاستقبال رفض الإرسال", reviewerId: "reception-demo" });
  }
  if (mode === "cli") {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return async (request) => {
      out.write(`\n──────── موافقة الاستقبال ────────\n`);
      out.write(`للحجز: ${request.arguments.appointment_id}\n`);
      out.write(`${request.arguments.message}\n`);
      const answer = await rl.question("\nأرسل الرسالة؟ [y/N] ");
      const approved = /^y(es)?$/i.test(answer.trim());
      return { approved, reason: approved ? undefined : "الاستقبال رفض الإرسال", reviewerId: "reception-desk" };
    };
  }
  throw new Error(`وضع مراجع غير معروف: ${mode}`);
}

import { runAgent, tool } from "@future-agi/omega-core";
import { functionModel, lastToolOutputs } from "@future-agi/omega-core/testing";

const APTS = { "A-1": { patient: "سارة", time: "16:30", paid: false } };

const getApt = tool({
  name: "get_appointment",
  description: "Look up one appointment by id.",
  inputSchema: { id: "string" },
  annotations: { readOnly: true },
  execute: ({ id }) => {
    const a = APTS[id];
    if (!a) throw new Error(`No appointment ${id}`);
    return { id, ...a };
  }
});

const model = functionModel({
  id: "policy",
  respond(request) {
    const outs = lastToolOutputs(request);
    if (outs.length === 0) {
      return { toolCalls: [{ id: "c1", name: "get_appointment", arguments: { id: "A-1" } }] };
    }
    return `done: ${JSON.stringify(outs.at(-1).output)}`;
  }
});

const result = await runAgent(
  { id: "smoke", name: "smoke", instructions: "look up A-1", model: "policy", tools: [getApt] },
  "check A-1",
  { providers: [model] }
);
console.log("CONTENT:", result.content);
console.log("TOOLS:", JSON.stringify(result.toolResults));
console.log("KEYS:", Object.keys(result).join(","));

import { expect, test, type APIResponse } from "@playwright/test";
import Ajv from "ajv";
import { send } from "../http";
import schema from "./answers.schema.json";

// What callers read. A change to a shape fails here until answers.schema.json says so.
const ajv = new Ajv({ allErrors: true, allowUnionTypes: true }).addSchema(schema);

function check(value: unknown, name: keyof typeof schema.definitions) {
  const valid = ajv.validate(`answers#/definitions/${name}`, value);
  expect(valid, `${name}: ${ajv.errorsText()} in ${JSON.stringify(value).slice(0, 500)}`).toBe(true);
}

async function matches(response: APIResponse, name: keyof typeof schema.definitions) {
  const body = await response.json();
  check(body, name);
  return body;
}

const call = (method: string, params?: object) => ({ jsonrpc: "2.0", id: 1, method, params });

test("the MCP answers keep their shapes", async ({ request }) => {
  await matches(await send(request, "/api/mcp", call("initialize")), "initialize");
  await matches(await send(request, "/api/mcp", call("tools/list")), "toolList");
  for (const window of ["24H", "7D", "30D"]) {
    const args = { csv: "timestamp,segment,value\n2026-03-10T12:00:00Z,alpha,10\nnot-a-date,x,1", window };
    const reply = await matches(await send(request, "/api/mcp", call("tools/call", { name: "summarize_events_csv", arguments: args })), "toolResult");
    check(JSON.parse(reply.result.content[0].text), "summary");
  }
});

test("MCP errors keep their shape", async ({ request }) => {
  await matches(await send(request, "/api/mcp", call("tools/call", { name: "summarize_events_csv" })), "toolError");
  for (const body of ["{", "[]", call("nope"), call("tools/call", { name: "nope" })]) {
    await matches(await send(request, "/api/mcp", body), "failure");
  }
});

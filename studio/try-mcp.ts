// Call the MCP the way Claude does: bun try-mcp.ts <tool> '<json>'   (no tool: list them)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { tmpdir } from "os";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "try", version: "1" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [import.meta.dir + "/mcp.ts"], env: { ...process.env, CLIP_NO_OPEN: "1" } as Record<string, string> }));
const [tool, args] = process.argv.slice(2);
if (!tool) console.log((await c.listTools()).tools.map((t) => t.name).join("\n"));
else { const r: any = await c.callTool({ name: tool, arguments: JSON.parse(args || "{}") }, undefined, { timeout: 120000 }); console.log(r.isError ? "ERROR" : "ok", r.content.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n"));
  for (const [i, x] of r.content.filter((x: any) => x.type === "image").entries()) { const f = `${tmpdir()}/clip-finisher-${tool}-${i + 1}.${x.mimeType.split("/")[1]}`; await Bun.write(f, Buffer.from(x.data, "base64")); console.log(`Picture to look at: ${f}`); }
  if (r.isError) process.exitCode = 1; }
await c.close();

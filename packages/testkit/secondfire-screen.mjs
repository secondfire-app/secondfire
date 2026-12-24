import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// The model endpoint is the only fixture between the official worker and the page helper.
export async function screenTrials(t, worker, begin, host) {
  const local = worker === "local";
  const python = local ? "python3" : `${worker}/python/bin/python3.13`;
  const script = local
    ? fileURLToPath(
        new URL(
          "../../infra/sandboxes/computer/secondfire-freefall/continuous.py",
          import.meta.url,
        ),
      )
    : `${worker}/continuous.py`;
  const commands = ["click 40 20", "press down"];
  let next;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const { messages } = JSON.parse(body);
    const content = messages.at(-1).content;
    assert.ok(content.some((part) => part.type === "image_url"));
    const text = messages[0].content.startsWith("Evaluate each question")
      ? JSON.stringify({
          answers: JSON.parse(content.at(-1).text).questions.map((q) => ({
            name: q.name,
            probability: 0,
            score: 0,
          })),
        })
      : `${commands[next] ?? "done"}\n`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(
      `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  t.after(() => server.close());
  for (const mode of ["step", "screen", "screen", "step", "step", "screen"]) {
    const command = await begin();
    const start = performance.now();
    const actionMs = [];
    let previous = start;
    next = 0;
    for (let i = 0; i < (mode === "step" ? commands.length : 1); i++) {
      const child = spawn(python, [...(local ? [] : ["-I", "-S"]), "-B", script], {
        timeout: 15000,
        env: { PATH: process.env.PATH },
      });
      const closed = once(child, "close");
      const lines = createInterface({ input: child.stdout });
      const send = (data) => child.stdin.write(`${JSON.stringify(data)}\n`);
      send({
        endpoint: `http://localhost:${server.address().port}/v1`,
        model: "fixture",
        token: "fixture-token",
        task: "Navigate the remote desktop to Index. Use only a single left click or a navigation key.",
        screen: true,
      });
      try {
        for await (const line of lines) {
          const packet = JSON.parse(line);
          if (packet.status === "capture") {
            const view = await host(command);
            assert.ok(view.navigationFrames);
            send({ frames: view.navigationFrames });
          } else {
            assert.equal(packet.status, "gesture");
            const { gesture, revision } = packet;
            const result = await host({
              ...command,
              screen: { ...command.screen, gesture, revision },
            });
            assert.equal(result.verified, true, `gesture ${next} revision ${revision}`);
            const now = performance.now();
            actionMs.push(Math.round(now - previous));
            previous = now;
            next++;
            assert.equal(result.completed, Number(next === commands.length));
            if (result.completed || mode === "step") break;
            send({ verified: true });
          }
        }
      } finally {
        child.kill("SIGKILL");
        await closed;
      }
    }
    assert.equal(next, commands.length);
    t.diagnostic(
      JSON.stringify({
        mode,
        firstMs: actionMs[0],
        actionMs,
        totalMs: Math.round(previous - start),
      }),
    );
  }
}

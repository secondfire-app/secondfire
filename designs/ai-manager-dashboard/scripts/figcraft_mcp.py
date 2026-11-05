#!/usr/bin/env python3
"""Minimal stdio MCP client for figcraft-cli (copied from weft-catalogo, adapted: client name, --no-system-fonts) (newline-delimited JSON-RPC 2.0, protocol 2025-06-18).

Spawns its own `figcraft-cli mcp` child, scoped with --automation-read-root / --automation-write-root.
It touches no global Claude/Codex config, no PATH and no other MCP server. Every request and response
is appended to an optional JSONL log, images and very long payloads shortened.
"""
import base64
import json
import os
import subprocess
import sys
import time

CLI = os.path.expanduser("~/.local/share/weft-figcraft/0.12.1/bin/figcraft-cli")
PROTOCOL = "2025-06-18"
LOG_TEXT_LIMIT = 4000


class McpError(RuntimeError):
    pass


class FigcraftMcp:
    def __init__(self, read_roots=(), write_roots=(), log_path=None, attach_port=None, cwd=None, no_system_fonts=False):
        args = [CLI, "mcp"]
        if no_system_fonts:
            args.append("--no-system-fonts")
        if attach_port is not None:
            args += ["--attach", str(attach_port)]
        else:
            for root in read_roots:
                args += ["--automation-read-root", root]
            for root in write_roots:
                args += ["--automation-write-root", root]
        self.args = args
        self.proc = subprocess.Popen(
            args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, cwd=cwd
        )
        self.next_id = 0
        self.log = open(log_path, "a", encoding="utf-8") if log_path else None
        self.calls = 0

    def _log(self, kind, payload):
        if not self.log:
            return
        text = json.dumps(payload, ensure_ascii=False)
        if len(text) > LOG_TEXT_LIMIT:
            text = json.dumps({"truncated_chars": len(text), "head": text[:LOG_TEXT_LIMIT]}, ensure_ascii=False)
        self.log.write(f"{time.strftime('%H:%M:%S')} {kind} {text}\n")
        self.log.flush()

    def rpc(self, method, params=None):
        self.next_id += 1
        msg = {"jsonrpc": "2.0", "id": self.next_id, "method": method}
        if params is not None:
            msg["params"] = params
        self._log(">>", msg)
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise McpError(f"server closed the stream during {method}")
            reply = json.loads(line)
            if reply.get("id") == self.next_id:
                break
        self._log("<<", reply)
        if "error" in reply:
            raise McpError(f"{method}: {reply['error']}")
        return reply["result"]

    def notify(self, method, params=None):
        msg = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            msg["params"] = params
        self._log(">>", msg)
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()

    def initialize(self):
        result = self.rpc(
            "initialize",
            {
                "protocolVersion": PROTOCOL,
                "capabilities": {},
                "clientInfo": {"name": "mip-dashboard-design", "version": "1"},
            },
        )
        self.notify("notifications/initialized")
        return result

    def tools(self):
        return self.rpc("tools/list", {})["tools"]

    def call_raw(self, name, arguments=None):
        self.calls += 1
        return self.rpc("tools/call", {"name": name, "arguments": arguments or {}})

    def call(self, name, arguments=None):
        """Call a tool; return parsed JSON of the first text block, or the raw text if it isn't JSON."""
        result = self.call_raw(name, arguments)
        text = "\n".join(c.get("text", "") for c in result.get("content", []) if c.get("type") == "text")
        if result.get("isError"):
            raise McpError(f"{name} {json.dumps(arguments)[:400]}: {text[:1200]}")
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return text

    def cmd(self, command, params=None):
        return self.call("run_command", {"command": command, "params": params or {}})

    def batch(self, commands, label=None):
        args = {"commands": commands}
        if label:
            args["label"] = label
        return self.call("batch", args)

    def screenshot_to(self, path, **arguments):
        """screenshot tool returns MCP image content; decode it to path, return its byte size."""
        result = self.call_raw("screenshot", arguments)
        if result.get("isError"):
            raise McpError(str(result)[:800])
        for block in result.get("content", []):
            if block.get("type") == "image":
                data = base64.b64decode(block["data"])
                with open(path, "wb") as fh:
                    fh.write(data)
                return len(data)
        raise McpError("screenshot returned no image")

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=10)
        except Exception as exc:  # the child is ours only; report and terminate it
            print(f"close: {exc}", file=sys.stderr)
            self.proc.terminate()
        if self.log:
            self.log.close()

import { describe, expect, it } from "vitest";
import {
  KOALA_WRITER_INSIDE_TOOLS,
  KOALA_WRITER_OUTSIDE_TOOLS,
  koalaWriterToolFromOutside,
} from "./koala-memory-writer-tools.js";
import { builtinAgentTools } from "./tools/builtin.tool-definition.js";

describe("Koala memory writer: which tools bring text from outside", () => {
  it("has classified every built-in tool, one way or the other", () => {
    const names = builtinAgentTools.map((tool) => tool.name);
    const unclassified = names.filter(
      (name) => !KOALA_WRITER_INSIDE_TOOLS.has(name) && !KOALA_WRITER_OUTSIDE_TOOLS.has(name),
    );
    // A new tool lands here: decide whether its result is the company's own or comes from outside.
    expect(unclassified).toEqual([]);
    const both = names.filter(
      (name) => KOALA_WRITER_INSIDE_TOOLS.has(name) && KOALA_WRITER_OUTSIDE_TOOLS.has(name),
    );
    expect(both).toEqual([]);
  });

  it("names no tool that does not exist", () => {
    const names = new Set(builtinAgentTools.map((tool) => tool.name));
    const gone = [...KOALA_WRITER_INSIDE_TOOLS, ...KOALA_WRITER_OUTSIDE_TOOLS].filter(
      (name) => !names.has(name),
    );
    expect(gone).toEqual([]);
  });

  it("takes as from outside whatever it does not know", () => {
    expect(koalaWriterToolFromOutside("cerca_memoria")).toBe(false);
    expect(koalaWriterToolFromOutside("remember")).toBe(false);
    expect(koalaWriterToolFromOutside("installation_propose")).toBe(false);
    expect(koalaWriterToolFromOutside("read_email")).toBe(true);
    expect(koalaWriterToolFromOutside("mcp__gmail__search")).toBe(true);
    expect(koalaWriterToolFromOutside("a_tool_added_tomorrow")).toBe(true);
    expect(koalaWriterToolFromOutside(null)).toBe(true);
  });
});

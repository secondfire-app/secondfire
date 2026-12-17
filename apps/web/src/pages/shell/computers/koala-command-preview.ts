type Preview = "ready" | "proposed" | "stopped";

// One proposal per mounted preview. Stop is final even if an earlier tap is replayed.
export function commandPreview(state: Preview, event: "propose" | "stop"): Preview {
  if (event === "stop") return "stopped";
  return state === "ready" ? "proposed" : state;
}

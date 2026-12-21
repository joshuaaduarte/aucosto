// Which tool an event type belongs to. The event log's index is on
// (userId, tool, at), so a read that only names a type has to walk past every
// phone and location row to find its few; naming the tool too lets it start in
// the right place. Pure so the mapping can be tested.

/** Types whose first word isn't the tool that records them. */
const TOOL_FOR_PREFIX: Record<string, string> = {
  project: "projects",
  plan: "calendar",
  user: "events",
};

/** "time.stopped" → "time"; null when the type has no prefix. */
export function toolForEventType(type: string): string | null {
  const dot = type.indexOf(".");
  if (dot <= 0) return null;
  const prefix = type.slice(0, dot);
  return TOOL_FOR_PREFIX[prefix] ?? prefix;
}

/** The distinct tools behind these types, or null when any can't be told. */
export function toolsForEventTypes(types: string[]): string[] | null {
  const tools = new Set<string>();
  for (const type of types) {
    const tool = toolForEventType(type);
    if (!tool) return null;
    tools.add(tool);
  }
  return tools.size > 0 ? [...tools] : null;
}

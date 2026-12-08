import { expect, it } from "vitest";
import { icon, sourceIcon } from "../../design/icons.js";

it("picks a glyph per agent type, with a fallback for unknown agents", () => {
  expect(sourceIcon("claude-code")).toBe("terminal");
  expect(sourceIcon("codex")).toBe("terminal");
  expect(sourceIcon("chatgpt-desktop")).toBe("window");
  expect(sourceIcon("claude-web")).toBe("globe");
  expect(sourceIcon("aider")).toBe("bot");
  expect(sourceIcon()).toBe("bot");
});

it("renders every glyph it can pick", () => {
  for (const name of ["terminal", "window", "globe", "bot", "chevron", "minus", "mark"]) expect(icon(name)).toMatch(/^<svg /);
  expect(icon("nope")).toBe("");
});

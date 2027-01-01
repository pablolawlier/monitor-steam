import { expect, test } from "vitest";
import { HEADLINES, PROMISES, THEMES } from "./dialogues";

const scenes = THEMES.flatMap((t) => t.scenes);

test("cada conversa é entre dois personagens e nenhuma fala está vazia", () => {
  for (const s of scenes) {
    expect(new Set(s.lines.map((l) => l.who)).size, s.id).toBe(2);
    for (const l of s.lines) expect(l.pt.trim() && l.en.trim(), l.audio).toBeTruthy();
  }
});

test("ids e áudios não se repetem", () => {
  const ids = [...THEMES.map((t) => t.id), ...scenes.map((s) => s.id)];
  const audios = [...scenes.flatMap((s) => s.lines), ...PROMISES, ...HEADLINES].map((l) => l.audio);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(audios).size).toBe(audios.length);
});

import { expect, test } from "vitest";
import { slugify } from "./router";

test("hero names become stable URLs", () => {
  expect(slugify("Mo & Krill")).toBe("mo-krill");
  expect(slugify("The Doorman")).toBe("the-doorman");
  expect(slugify("Água  Viva!")).toBe("agua-viva");
});

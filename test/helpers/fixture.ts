import { fileURLToPath } from "node:url";
import { Library } from "../../src/core/library.js";
import { dirSource } from "./dirSource.js";

export const FIXTURE = fileURLToPath(new URL("../fixtures/library", import.meta.url));
export const pub = new Library(dirSource(FIXTURE), "public");
export const full = new Library(dirSource(FIXTURE), "full");

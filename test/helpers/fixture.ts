import { fileURLToPath } from "node:url";
import { Library } from "../../src/core/library.js";
import { dirSource } from "./dirSource.js";

export const FIXTURE = fileURLToPath(new URL("../fixtures/library", import.meta.url));
export const pub = new Library(dirSource(FIXTURE), "public");
export const full = new Library(dirSource(FIXTURE), "full");

export const FIXTURE_EN = fileURLToPath(new URL("../fixtures/library-en", import.meta.url));
export const pubEn = new Library(dirSource(FIXTURE_EN), "public");
export const fullEn = new Library(dirSource(FIXTURE_EN), "full");

import type { Io } from "../../src/cli/io.js";

export interface FakeIo extends Io {
  out: string;
  opened: string[];
  asked: string[];
}

/** Io with scripted answers; throws if asked more questions than scripted. */
export function fakeIo(answers: string[], o: { isTTY?: boolean } = {}): FakeIo {
  const queue = [...answers];
  const io: FakeIo = {
    out: "",
    opened: [],
    asked: [],
    isTTY: o.isTTY ?? true,
    print: (s) => { io.out += s + "\n"; },
    ask: async (q) => {
      io.asked.push(q);
      io.out += q;
      if (queue.length === 0) throw new Error(`unexpected question: ${q}`);
      return queue.shift()!;
    },
    openUrl: async (u) => { io.opened.push(u); },
  };
  return io;
}

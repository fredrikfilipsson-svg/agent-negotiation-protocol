// One lock in a process of its own, so that a test can kill it at any moment. Commands come as lines of JSON.
import { createInterface } from "node:readline";
import { runLock } from "../src/run.js";

const running = await runLock(process.argv[2], { log: () => {} });
const { service, lock } = running;
const calls = {
  ask: ([id]) => service.person.ask(id),
  approve: ([id, want, answer]) => service.person.approve(id, want, answer),
  goOn: ([id]) => service.person.goOn(id),
  open: ([invite, peer]) => service.person.open(invite, peer),
  invite: ([to]) => service.person.invite(to),
  view: () => service.person.view(),
  record: ([id]) => lock.record(id),
};
console.log(JSON.stringify({ ready: true }));
createInterface({ input: process.stdin }).on("line", async (line) => {
  const { n, call, args } = JSON.parse(line);
  console.log(JSON.stringify({ n, r: await calls[call](args) }));
});

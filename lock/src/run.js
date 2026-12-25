// Starts one lock: its folder, its core and its three doors.
import { openAiDoor } from "./ai-door.js";
import { createBooks } from "./books.js";
import { isPractice } from "./book.js";
import { claimFolder, openLog } from "./disk.js";
import { readHome } from "./home.js";
import { createLock } from "./lock.js";
import { openNetDoor } from "./net-door.js";
import { createService } from "./service.js";
import { openWindow } from "./window-door.js";

export async function runLock(folder, { log = console.log, host = "127.0.0.1" } = {}) {
  const release = claimFolder(folder);
  const open = [];
  const stop = async () => { for (const end of open.reverse()) await end(); release(); };
  try {
    const home = readHome(folder);
    const disk = openLog(home.files.log);
    open.push(() => disk.close());
    const books = createBooks({ domain: home.domain, own: home.book, ports: home.peers });
    const lock = createLock({ domain: home.domain, company: home.company, kid: home.kid, key: home.key, policy: home.policy, books: books.get, store: disk });
    const service = createService({ lock, books, kept: disk.entries, log });
    open.push(() => service.stop());
    const network = await openNetDoor({ service, company: home.company, port: home.ports.network, host });
    open.push(network.close);
    const ai = await openAiDoor({ service, token: home.ai.token, port: home.ports.ai });
    open.push(ai.close);
    const window = await openWindow({ service, home, port: home.ports.window });
    open.push(window.close);
    service.start();
    return { home, lock, service, network, ai, window, stop, checkPublished: () => checkPublished({ home, books, service }) };
  } catch (e) {
    await stop();
    throw e;
  }
}

/** Does our own web domain show the file this lock works with? Others refuse us when it does not. */
async function checkPublished({ home, books, service }) {
  if (isPractice(home.domain)) return (service.published = { ok: true });
  try {
    const shown = await books.fetchBook(home.domain);
    service.published = shown.hash === home.book().hash ? { ok: true } : { ok: false, why: `${home.domain} shows an older key file. Put ${home.files.book} there again, exactly as it is.` };
  } catch (e) { service.published = { ok: false, why: `${e.message}. Put ${home.files.book} there, exactly as it is.` }; }
  return service.published;
}

import { world, openMatter } from "./world.mjs";
import { verifyLog } from "./org.mjs";

const w = await world();
try {
  const matter = await openMatter(w);
  console.log("1. Matter open: a partner of the firm proposed, the client's counsel accepted.");
  const bytes = Buffer.alloc(5 * 1024 * 1024, "contract ");
  const { document, statement } = w.firm.prepare(matter, { name: "contract.pdf", mediaType: "application/pdf", bytes, until: Math.floor(Date.now() / 1000) + 3600 });
  try { await w.firm.share(matter, "pablo", statement, w.paralegal.sign(statement)); }
  catch (e) { console.log(`2. The paralegal tries to send it: refused (${e.code}).`); }
  await w.firm.share(matter, "ana", statement, w.partner.sign(statement));
  const got = await w.client.fetchDocument(matter, document, "carla");
  console.log(`3. The partner approves. The client reads ${got.name}, ${got.bytes.length} bytes, hash checked.`);
  await w.firm.end(matter, "ana", document);
  try { await w.client.fetchDocument(matter, document, "carla"); }
  catch (e) { console.log(`4. The firm withdraws it: the next read is refused (${e.code}). A copy already downloaded stays.`); }
  for (const org of [w.firm, w.client]) {
    const log = await org.exportLog(matter);
    console.log(`5. ${org.id}: ${log.entries.length} entries, chain and signature ${verifyLog(log, org.key) ? "correct" : "WRONG"}.`);
  }
} finally { w.close(); }

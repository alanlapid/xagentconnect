// A time-stamp authority for tests, made with openssl: a root and, under it, a certificate for time-stamping (or, to be refused, for something else).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function authority(name = "test", usage = "critical,timeStamping", essAlgorithm = "sha256") {
  const dir = mkdtempSync(join(tmpdir(), "xac-tsa-")), at = file => join(dir, file);
  const openssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  const close = () => rmSync(dir, { recursive: true, force: true });
  try {
    openssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", "root.key", "-out", "root.pem", "-days", "30", "-subj", `/CN=${name} root`);
    openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "tsa.key", "-out", "tsa.csr", "-subj", `/CN=${name} time-stamping`);
    writeFileSync(at("ext"), `basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=${usage}\n`);
    openssl("x509", "-req", "-in", "tsa.csr", "-CA", "root.pem", "-CAkey", "root.key", "-CAcreateserial", "-out", "tsa.pem", "-days", "30", "-extfile", "ext");
    writeFileSync(at("serial"), "01\n");
    writeFileSync(at("tsa.cnf"), `[tsa]\ndefault_tsa=t\n[t]\nserial=${at("serial")}\nsigner_cert=${at("tsa.pem")}\nsigner_key=${at("tsa.key")}\nsigner_digest=sha256\ndefault_policy=1.2.3.4.1\ndigests=sha256\ness_cert_id_alg=${essAlgorithm}\n`);
  } catch (e) { close(); throw e; }
  const stamp = async query => { writeFileSync(at("q.tsq"), query); openssl("ts", "-reply", "-config", "tsa.cnf", "-queryfile", "q.tsq", "-out", "r.tsr"); return readFileSync(at("r.tsr")); };
  return { stamp, root: readFileSync(at("root.pem"), "utf8"), at, openssl, close };
}

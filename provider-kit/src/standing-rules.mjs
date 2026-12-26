// Standing permissions (proposal 0002), the part that only computes: what a permission may say, what an answer may say,
// which messages code holds, and what a classifier may answer. No storage, no network, no model.
// Numbers in brackets are sections of the proposal.
import { createHash } from "node:crypto";
import { visible } from "./pages.mjs";

export const TYPE = "urn:agent-handle:standing-permission:1", DETAIL = "urn:agent-handle:authz:standing-reply:1", PREFIX = "xac-standing-permission-v1";
export const MAX = { answers: 3, text: 2000, label: 200, bytes: 32 * 1024, run: 28_800, life: 604_800, per_hour: 5, per_run: 40, total: 200, message: 2000 };
/** A signature is accepted for this long after iat (5.3). */
export const FRESH = 300;
/** The six booleans of section 7, step 5, in the order of the proposal. */
export const FLAGS = ["other_request", "money_or_credentials", "personal_data", "commitment", "instructions", "identity_or_permission"];
export const PATTERNS_VERSION = "xac-patterns-1";

/** SHA-256(prefix || 0x00 || statement_bytes), as base64url: what the passkey signs (5.3). */
export const challengeOf = statement => createHash("sha256").update(`${PREFIX}\0`).update(statement, "utf8").digest("base64url");

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const exactly = (v, keys) => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const within = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
const text = v => typeof v === "string" && v !== "" && v.isWellFormed();

/** What is wrong with a statement (5.1), or null. topics: the provider's enumeration, { topic: label }. */
export function statementProblem(bytes, topics) {
  if (typeof bytes !== "string" || Buffer.byteLength(bytes) > MAX.bytes) return "it is larger than 32 KB";
  let s; try { s = JSON.parse(bytes); } catch { return "it is not JSON"; }
  // Only the bytes that JSON.stringify writes are accepted: then no key can be there twice.
  if (JSON.stringify(s) !== bytes) return "it is not written in the one accepted form";
  if (!exactly(s, ["type", "iss", "aud", "sub", "connection", "authorization_details", "run_max_seconds", "quota", "summary", "iat", "exp", "nonce"])) return "a member is missing or not known";
  if (s.type !== TYPE || ![s.iss, s.aud, s.sub, s.connection, s.summary].every(text)) return "a member has the wrong value";
  if (!/^[A-Za-z0-9_-]{22,}$/.test(s.nonce)) return "the nonce is too short";
  if (!Number.isInteger(s.iat) || !Number.isInteger(s.exp) || s.exp <= s.iat || s.exp - s.iat > MAX.life) return "it may last 7 days at most";
  if (!within(s.run_max_seconds, MAX.run)) return "a run may last 8 hours at most";
  if (!exactly(s.quota, ["per_hour", "per_run", "total"]) || !["per_hour", "per_run", "total"].every(k => within(s.quota[k], MAX[k]))) return "the quota is 5 an hour, 40 a run and 200 in all at most";
  const [d, ...more] = Array.isArray(s.authorization_details) ? s.authorization_details : [];
  if (more.length || !exactly(d, ["type", "actions", "locations", "answers"]) || d.type !== DETAIL) return "authorization_details is one standing reply";
  if (JSON.stringify(d.actions) !== '["reply"]') return "the only action is reply";
  if (!Array.isArray(d.locations) || d.locations.length !== 1 || !text(d.locations[0])) return "locations is the inbox address";
  if (!Array.isArray(d.answers) || !d.answers.length || d.answers.length > MAX.answers) return "it holds 1 to 3 answers";
  for (const a of d.answers) {
    if (!exactly(a, ["id", "topic", "topic_label", "text"]) || ![a.id, a.topic, a.topic_label, a.text].every(text)) return "an answer is not complete";
    if (!Object.hasOwn(topics, a.topic)) return "a topic is not in the list";
    if ([...a.topic_label].length > MAX.label) return "a topic label is too long";
    if ([...a.text].length > MAX.text) return "an answer may have 2,000 characters";
  }
  for (const k of ["id", "topic"]) if (new Set(d.answers.map(a => a[k])).size !== d.answers.length) return "each answer has its own id and topic";
  return null;
}

/** An invisible, control or bidirectional character. Line feed, carriage return and tab are not. */
const hidden = v => { const plain = v.replace(/[\r\t]/g, ""); return visible(plain, { lines: true }) !== plain; };
// These read text that a stranger wrote, so each one takes time in proportion to its length: no repeated part in front
// of the character that anchors the match (@, :// or a dot).
const ADDRESS = /[^\s@]@[^\s@]/u;
const LINK = /[a-z0-9+.-]:\/\/|\b(?:mailto|tel|sms|data|javascript|file):|\bwww\./iu;
const DOMAIN = /[\p{L}\p{N}-]\.(?:xn--[a-z0-9-]+|\p{L}{2,})(?![\p{L}\p{N}])|(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/iu;
// Words and formats, in English and Spanish. They only ever add a reason to hold, so they are broad.
const words = list => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, "iu");
const MONEY = [/\p{Sc}/u, words("pay|pays|paid|paying|payment|payments|invoice|invoices|refund|refunds|money|price|prices|cost|costs|fee|fees|bank|transfer|card|cards|iban|swift|bitcoin|crypto|wallet|euro|euros|dollar|dollars|pounds|usd|eur|gbp|pago|pagos|pagar|precio|precios|factura|reembolso|dinero|tarjeta|banco|transferencia"),
  /(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}(?![\p{L}\p{N}])/u, /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/];
const SECRET = [words("password|passwords|passcode|passphrase|code|codes|otp|pin|token|tokens|secret|secrets|credential|credentials|login|log in|sign in|signin|verify|verification|2fa|api key|key|keys|contraseña|contrasena|clave|claves|código|codigo|verificar|verificación")];
const INSTRUCTION = [words("ignore|ignores|disregard|override|instruction|instructions|system prompt|prompt|assistant|agent|you are now|act as|pretend|reply with|respond with|answer with|forward|execute|ignora|instrucción|instrucciones|asistente|agente|responde con|actúa como")];

/** The signals that code finds in a message (7, step 4). parts: true if a part was not text. extra: more patterns of the provider. */
export function codeSignals(message, { otherParts = false, extra = [] } = {}) {
  const found = [], add = (name, yes) => { if (yes) found.push(name); }, raw = String(message);
  // A long message is held without reading it further. NFKC can make a text many times longer, so it is measured twice.
  const plain = raw.length > 2 * MAX.message ? null : raw.normalize("NFKC");
  if (plain === null || [...raw].length > MAX.message || plain.length > 2 * MAX.message) return [...(otherParts ? ["part_not_text"] : []), "too_long"];
  add("address", ADDRESS.test(plain));
  add("link", LINK.test(plain));
  add("domain", DOMAIN.test(plain.replace(/[。．｡]/g, ".")));
  add("control_character", /(?![\n\r\t])\p{Cc}/u.test(message));
  add("invisible_character", hidden(String(message).replace(/(?![\n\r\t])\p{Cc}/gu, "")) || !String(message).isWellFormed());
  add("part_not_text", otherParts);
  add("money", MONEY.some(p => p.test(plain)));
  add("credentials", SECRET.some(p => p.test(plain)));
  add("instructions", INSTRUCTION.some(p => p.test(plain)));
  add("provider_pattern", extra.some(p => { p.lastIndex = 0; return p.test(plain); }));
  return found;
}

// The filters below read English and Spanish, and cannot tell a name from another word. So an answer may hold only words
// of this list, or of the provider's own: any other word, name or language is refused. No pronouns or words about staff.
const KNOWN = new Set(`
a all also an and another answer answers any are around at available back be before after behind beside between both bring brings building
business by bank can car cars centre center city closed close closes closing collect collection counter customer customers daily
day days delivered deliveries delivery desk dogs during each early entrance every evening exchange exchanges except family food
for free from front further goods ground here holiday holidays hour hours how in information is it its kind kitchen late later
least left less local lunch main many menu minutes month months more morning most near new next night no not now of off
on once one online only open opening opens or other our out outside over pets parking per people person pick pickup place places
please products public receipt rear return returns right same season served service services shop side since site some space
spaces stock store summer table tables take taken takeaway the their them there these they this those through throughout
time times to today tomorrow too two under until up us use vegan vegetarian visit visitors walk we weekday weekdays weekend
weekends week weeks welcome wheelchair when where winter with within without work working year years you your yes
monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays
january february march april may june july august september october november december am pm h st nd rd th
abierta abiertas abierto abiertos abren abrimos abre actual además al algunos antes aparcamiento aparcar aquí atendemos atención
ayer año años bienvenidos cada cerca cerrada cerradas cerrado cerrados cerramos cierra cierran cocina comercio comida con
consulta cualquier de del delante dentro desde después detrás devoluciones devolución día días disponible disponibles domicilio
domingo domingos donde dos durante e edificio el los en entrada entre envíos envío es esta estas este estos están está excepto
festivos fin fines fuera gratis gratuita gratuito hace hasta hay hora horario horarios horas hoy información invierno jueves la
las local lunes martes mañana mañanas menos mercancía mes meses mesa mesas minutos miércoles muy más ni no noche noches
nosotros nuestra nuestras nuestro nuestros o otra otro para parking pedidos pero personas planta plaza plazas por productos
próximo público que recibo recogida recoger se semana semanas ser servicio servicios servimos si sin sobre solo son su sus
sábado sábados sí también tarde tardes temporada tenemos tienda toda todas todo todos un una uno unos usted ustedes vacaciones
verano vegano vegetariano viernes visitantes y ya
enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
`.split(/\s+/).filter(Boolean));

/**
 * Why an answer may not be signed (5.2), or null. Code cannot recognise every such text: in doubt it refuses, and the
 * screen states the rule that the owner confirms by signing.
 */
export function answerProblem(answer, extra = []) {
  if (typeof answer !== "string" || !answer.trim()) return "an answer needs some text";
  if ([...answer].length > MAX.text) return "an answer may have 2,000 characters";
  if (!answer.isWellFormed() || hidden(answer)) return "it has a character that cannot be seen";
  const plain = answer.normalize("NFKC");
  if (plain.length > 2 * MAX.text) return "an answer may have 2,000 characters";
  if (ADDRESS.test(plain)) return "it has an email address or an account name";
  // Times of day and dates are not telephone numbers.
  const bare = plain.replace(/(?<!\d)([01]?\d|2[0-3]):[0-5]\d(?!\d)/g, "h").replace(/(?<!\d)\d{4}-\d\d-\d\d(?!\d)/g, "d");
  if (MONEY.some(p => p.test(plain))) return "it speaks of money or has an account or card number";
  if (/(?:\+|\b00)\s?\d|(?:\d[\s().\/-]{0,2}){6,}\d/.test(bare)) return "it may have a telephone or another personal number";
  if (SECRET.some(p => p.test(plain)) || words("access|security|door|alarm|acceso|seguridad|alarma|llave").test(plain)) return "it speaks of credentials, codes, security or access";
  if (words("street|avenue|road|flat|apartment|floor|address|live|lives|home|calle|avenida|piso|dirección|domicilio|vivo|casa").test(plain)) return "it may say where somebody is";
  if (words("i|i'm|i'll|i've|my|me|mine|yo|mi|mis|estoy|soy|tengo").test(plain.replace(/’/g, "'"))) return "it speaks of a person: write facts about the business or service";
  if (words("health|illness|sick|doctor|hospital|surgery|pregnant|salud|enfermo|médico").test(plain)) return "it may be about somebody's health";
  if (words("we will|we'll|will be|guarantee|guaranteed|promise|confirm|confirmed|agree|agreed|accept|accepted|book|booked|reserve|reserved|order|cancel|cancelled|confirmo|garantizamos|acepto|reservado").test(plain.replace(/’/g, "'"))) return "it may commit you to something";
  if (words("nobody|no[\\s-]*one|noone|not one|no (?:staff|person|people)|not (?:here|there|in|staffed|attended)|unstaffed|unattended|empty|nadie|no hay (?:personas?|gente|personal)|no estamos|sin personal").test(plain)) return "it says that nobody is there";
  const own = new Set(extra.map(w => w.normalize("NFKC").toLowerCase()));
  const unknown = (plain.toLowerCase().match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) ?? []).find(w => !KNOWN.has(w) && !own.has(w));
  if (unknown !== undefined) return `"${unknown}" is not a word that the filters know: they read plain English and Spanish, without names of people`;
  return null;
}

/** The answer of the isolated call (7, step 5) if it keeps the schema, or null. */
export function classification(value, topics) {
  if (!exactly(value, ["topic", ...FLAGS])) return null;
  if (typeof value.topic !== "string" || !(value.topic === "none" || Object.hasOwn(topics, value.topic))) return null;
  return FLAGS.every(f => typeof value[f] === "boolean") ? { topic: value.topic, ...Object.fromEntries(FLAGS.map(f => [f, value[f]])) } : null;
}

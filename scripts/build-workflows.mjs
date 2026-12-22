// Generates the importable n8n workflows. Run: npm run n8n:build
// Shared nodes (signing, verification) are written once here instead of three times by hand.
import { writeFileSync } from "node:fs";

const CREDENTIALS = {
  verify: { crypto: { id: "lendloopVerify01", name: "LendLoop: Convex to n8n" } },
  sign: { crypto: { id: "lendloopSign0001", name: "LendLoop: n8n to Convex" } },
  smtp: { smtp: { id: "lendloopSmtp0001", name: "LendLoop: SMTP" } },
};
const FROM = "LendLoop <no-reply@lendloop.example>";
const API = "__CONVEX_SITE_URL__"; // replaced at import time by n8n/setup.sh

let x = 0;
const node = (name, type, typeVersion, parameters, extra = {}) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type: `n8n-nodes-base.${type}`,
  typeVersion,
  position: [(x += 220), extra.row ?? 0],
  parameters,
  ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== "row")),
});
const code = (name, jsCode, extra) => node(name, "code", 2, { mode: "runOnceForEachItem", jsCode }, extra);
const hmac = (name, value, credentials) =>
  node(name, "crypto", 2, {
    action: "hmac", type: "SHA256", value, dataPropertyName: "mac", encoding: "hex",
  }, { credentials });
const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 };
const email = (name, parameters, extra = {}) =>
  node(name, "emailSend", 2.1, {
    fromEmail: FROM, emailFormat: "text", options: { appendAttribution: false }, ...parameters,
  }, { credentials: CREDENTIALS.smtp, ...retry, ...extra });

/** Prepare, HMAC, call: the signature covers method, path and the exact raw body. */
const signedCall = (label, method, path, bodyExpression) => [
  code(`Prepare ${label}`, `const t = Math.floor(Date.now() / 1000);
const raw = ${bodyExpression};
return { json: { t, raw, message: \`\${t}.${method}.${path}.\${raw}\` } };`),
  hmac(`Sign ${label}`, "={{ $json.message }}", CREDENTIALS.sign),
  node(`Call ${label}`, "httpRequest", 4.2, {
    method,
    url: `${API}${path}`,
    sendHeaders: true,
    headerParameters: {
      parameters: [{ name: "X-LendLoop-Signature", value: "=t={{ $json.t }},v1={{ $json.mac }}" }],
    },
    ...(method === "POST"
      ? { sendBody: true, contentType: "raw", rawContentType: "application/json", body: "={{ $json.raw }}" }
      : {}),
    options: { timeout: 15000 },
  }, retry),
];

const link = (connections, from, to, output = 0) => {
  const main = ((connections[from.name] ??= { main: [] }).main);
  while (main.length <= output) main.push([]);
  main[output].push({ node: to.name, type: "main", index: 0 });
};
const chain = (connections, nodes) => nodes.slice(1).forEach((n, i) => link(connections, nodes[i], n));

const save = (file, id, name, nodes, connections, settings = {}) => {
  x = 0;
  const workflow = {
    id, name, nodes, connections, active: false,
    settings: { executionOrder: "v1", timezone: "UTC", ...settings }, pinData: {},
  };
  writeFileSync(new URL(`../n8n/workflows/${file}`, import.meta.url), JSON.stringify(workflow, null, 2) + "\n");
};
const ERROR_WORKFLOW = { errorWorkflow: "lendloopErrors01" };

// 1. Request notification
{
  const c = {};
  const hook = node("Webhook", "webhook", 2, {
    httpMethod: "POST", path: "lendloop-events", responseMode: "responseNode", options: { rawBody: true },
  }, { webhookId: "lendloop-events" });
  const read = code("Read raw body", `const header = String($json.headers["x-lendloop-signature"] ?? "");
const [, t = "", mac = ""] = /^t=(\\d{1,12}),v1=([0-9a-f]{64})$/.exec(header) ?? [];
const raw = (await this.helpers.getBinaryDataBuffer($itemIndex, "data")).toString("utf8");
return { json: { t, received: mac, raw } };`);
  const expected = hmac("Expected signature", "={{ $json.t }}.{{ $json.raw }}", CREDENTIALS.verify);
  const check = code("Verify signature", `const { t, received, mac, raw } = $json;
// No early exit: the comparison takes the same time wherever the first difference is.
let diff = received.length ^ mac.length;
for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ received.charCodeAt(i);
const fresh = Math.abs(Date.now() / 1000 - Number(t)) <= 300;
const valid = diff === 0 && fresh;
return { json: valid ? { valid, event: JSON.parse(raw) } : { valid } };`);
  const gate = node("Valid?", "if", 2.2, {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [{
        id: "valid", leftValue: "={{ $json.valid }}", rightValue: "",
        operator: { type: "boolean", operation: "true", singleValue: true },
      }],
      combinator: "and",
    },
    options: {},
  });
  const write = code("Write message", `const { kind, recipientName, recipientEmail, toolName, startDate, endDate } = $json.event;
const dates = \`\${startDate} to \${endDate}\`;
const messages = {
  "loan.requested": ["New request", \`A neighbor would like to borrow \${toolName} (\${dates}).\`],
  "loan.approved": ["Request approved", \`You can borrow \${toolName} (\${dates}).\`],
  "loan.declined": ["Request declined", \`\${toolName} is not available (\${dates}).\`],
  "loan.cancelled": ["Request cancelled", \`The request for \${toolName} (\${dates}) was cancelled.\`],
  "loan.returned": ["Loan closed", \`\${toolName} was marked as returned. Thank you.\`],
};
if (!messages[kind]) throw new Error("Unknown event kind");
const [subject, text] = messages[kind];
return { json: { to: recipientEmail, subject: \`LendLoop: \${subject}\`, text: \`Hi \${recipientName},\\n\\n\${text}\\n\\nLendLoop\` } };`);
  const send = email("Send notification", {
    toEmail: "={{ $json.to }}", subject: "={{ $json.subject }}", text: "={{ $json.text }}",
  });
  const respond = (name, responseCode, row) =>
    node(name, "respondToWebhook", 1.1, { respondWith: "noData", options: { responseCode } }, { row });
  const ok = respond("Accept", 204);
  const no = respond("Reject", 401, 200);
  chain(c, [hook, read, expected, check, gate, write, send, ok]);
  link(c, gate, no, 1);
  save("request-notification.json", "lendloopNotify01", "LendLoop: request notification",
    [hook, read, expected, check, gate, write, send, ok, no], c, ERROR_WORKFLOW);
}

// 2. Overdue reminders
{
  const c = {};
  const schedule = node("Every day at 08:00 UTC", "scheduleTrigger", 1.2, {
    rule: { interval: [{ field: "days", triggerAtHour: 8 }] },
  });
  const manual = node("Run now", "manualTrigger", 1, {}, { row: 200 });
  const fetchDue = signedCall("overdue list", "GET", "/n8n/overdue", '""');
  const split = node("One item per loan", "splitOut", 1, { fieldToSplitOut: "loans", options: {} });
  // Claim before sending, so overlapping runs cannot email the same borrower twice.
  const claim = signedCall("reminder claim", "POST", "/n8n/reminders",
    'JSON.stringify({ loanId: $json.loanId, day: $json.day, status: "sending" })');
  const won = node("Keep claimed only", "filter", 2.2, {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [{
        id: "claimed", leftValue: "={{ $json.result }}", rightValue: "recorded",
        operator: { type: "string", operation: "equals" },
      }],
      combinator: "and",
    },
    options: {},
  });
  const loan = '$("One item per loan").item.json';
  const send = email("Send reminder", {
    toEmail: `={{ ${loan}.borrowerEmail }}`,
    subject: `=LendLoop: {{ ${loan}.toolName }} is overdue`,
    text: `=Hi {{ ${loan}.borrowerName }},\n\n{{ ${loan}.toolName }} was due back on {{ ${loan}.endDate }}. Please return it to your neighbor.\n\nLendLoop`,
  }, { onError: "continueErrorOutput" });
  const outcome = (name, status, row) => code(name, `const { loanId, day } = $("One item per loan").item.json;
return { json: { loanId, day, status: "${status}" } };`, { row });
  const sent = outcome("Mark sent", "sent");
  const failed = outcome("Mark failed", "failed", 200);
  const writeBack = signedCall("reminder status", "POST", "/n8n/reminders", "JSON.stringify($json)");
  const anyFailed = node("Raise if a reminder failed", "code", 2, {
    mode: "runOnceForAllItems",
    jsCode: `const failed = $input.all().length;
throw new Error(\`\${failed} overdue reminder(s) could not be sent\`);`,
  }, { row: 400 });
  chain(c, [schedule, ...fetchDue, split, ...claim, won, send, sent, ...writeBack]);
  link(c, manual, fetchDue[0]);
  link(c, send, failed, 1);
  link(c, failed, writeBack[0]);
  // Runs after the write-back, so the status is stored before the run is marked as failed.
  link(c, failed, anyFailed);
  save("overdue-reminders.json", "lendloopOverdue1", "LendLoop: overdue reminders",
    [schedule, manual, ...fetchDue, split, ...claim, won, send, sent, failed, ...writeBack, anyFailed], c, ERROR_WORKFLOW);
}

// 3. Error workflow
{
  const c = {};
  const trigger = node("On workflow error", "errorTrigger", 1, {});
  const report = signedCall("failure report", "POST", "/n8n/failures", `JSON.stringify({
  executionId: String($json.execution?.id ?? \`trigger-\${Date.now()}\`),
  workflow: $json.workflow?.name ?? "unknown",
  node: $json.execution?.lastNodeExecuted ?? "trigger",
  message: String($json.execution?.error?.message ?? $json.trigger?.error?.message ?? "unknown").slice(0, 500),
})`);
  chain(c, [trigger, ...report]);
  save("error-handler.json", "lendloopErrors01", "LendLoop: error handler", [trigger, ...report], c);
}

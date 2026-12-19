// Seeds the dev-environment operator account into data/db.json.
// DEV ONLY: operator password is generated here and delivered privately in the
// implementation report — never published on the public site.
import fs from "fs";
import path from "path";
import bcrypt from "/home/z/my-project/snad-site/node_modules/bcryptjs/index.js";

const DB = path.join("/home/z/my-project/snad-site", "data", "db.json");
const email = "operator@sanad.sa";
const password = process.argv[2] || "SanadDev!2026";

let db = {};
if (fs.existsSync(DB)) db = JSON.parse(fs.readFileSync(DB, "utf-8"));
db.users = db.users || [];
if (db.users.some((u) => u.email === email)) {
  console.log("operator already exists");
  process.exit(0);
}
db.users.push({
  id: "seed-operator-001",
  email,
  name: "SANAD Operator (Dev)",
  passwordHash: bcrypt.hashSync(password, 10),
  accountType: "company",
  role: "operator",
  createdAt: new Date().toISOString(),
  marketingConsent: false,
});
fs.mkdirSync(path.dirname(DB), { recursive: true });
fs.writeFileSync(DB, JSON.stringify(db, null, 2));
console.log("operator seeded:", email);

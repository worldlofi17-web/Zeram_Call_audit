import "dotenv/config";
import mysql from "mysql2/promise";

const DEMO_CODES = ["NWB-1001", "HLX-2002", "VTX-3003"];
const DEMO_EMAILS = [
  "manager@northwind.example",
  "analyst@northwind.example",
  "viewer@northwind.example",
  "manager@helixcare.example",
  "analyst@helixcare.example",
];

const connection = await mysql.createConnection({
  host: process.env.MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD || "",
  database: process.env.MYSQL_DATABASE || "auditpulse_ai",
  allowPublicKeyRetrieval: true,
});

const placeholders = (values) => values.map(() => "?").join(", ");

try {
  const [clients] = await connection.query(
    `SELECT id, code, name FROM clients WHERE code IN (${placeholders(DEMO_CODES)})`,
    DEMO_CODES,
  );
  const [users] = await connection.query(
    `SELECT id, email FROM users WHERE email IN (${placeholders(DEMO_EMAILS)})`,
    DEMO_EMAILS,
  );

  console.log(`Found ${clients.length} demo client(s) and ${users.length} demo user(s).`);
  if (!clients.length && !users.length) {
    console.log("Nothing to clean up.");
  } else {
    if (users.length) {
      await connection.query(
        `DELETE FROM users WHERE email IN (${placeholders(DEMO_EMAILS)})`,
        DEMO_EMAILS,
      );
      console.log(`Deleted ${users.length} demo user(s).`);
    }
    if (clients.length) {
      await connection.query(
        `DELETE FROM clients WHERE code IN (${placeholders(DEMO_CODES)})`,
        DEMO_CODES,
      );
      console.log(`Deleted ${clients.length} demo client(s) and their cascaded records.`);
    }
  }

  const tables = ["users", "clients", "campaigns", "calls", "audits", "alerts", "upload_batches", "processing_jobs"];
  for (const table of tables) {
    const [[row]] = await connection.query(`SELECT COUNT(*) AS total FROM \`${table}\``);
    console.log(`  ${table}: ${row.total}`);
  }
} finally {
  await connection.end();
}

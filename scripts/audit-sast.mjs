// scripts/audit-sast.mjs
/**
 * Escáner SAST multiplataforma (Windows / macOS / Linux) — ATRIL v5.0 (CLN-03 / SEG-06).
 * Detecta secretos hardcodeados, JWTs service_role de Supabase y llaves privadas en todo el árbol.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_TARGETS = [
  'src',
  'server',
  'netlify',
  'supabase',
  'tests',
  'scripts',
  'App.tsx',
  'package.json',
  'netlify.toml',
  'app.json',
  '.env.example',
];
const PATTERNS = [
  { name: 'SUPABASE_SERVICE_ROLE_KEY', re: /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*['"`][^'"`]{12,}/ },
  { name: 'STRIPE_LIVE_SECRET', re: /sk_live_[0-9A-Za-z]{12,}/ },
  { name: 'OPENAI_SECRET_KEY', re: /sk-proj-[0-9A-Za-z_-]{16,}/ },
  { name: 'GOOGLE_API_KEY', re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'PRIVATE_KEY_PEM', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

function esJwtServiceRole(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson);
    return payload && payload.role === 'service_role';
  } catch {
    return false;
  }
}

function walk(entryPath, files = []) {
  if (!fs.existsSync(entryPath)) return files;
  const stat = fs.statSync(entryPath);
  if (stat.isFile()) {
    files.push(entryPath);
    return files;
  }
  for (const name of fs.readdirSync(entryPath)) {
    if (name === 'node_modules' || name === '.git' || name === 'dist') continue;
    walk(path.join(entryPath, name), files);
  }
  return files;
}

const findings = [];
for (const target of SCAN_TARGETS) {
  for (const file of walk(path.join(ROOT, target))) {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const pat of PATTERNS) {
        if (pat.re.test(line)) {
          findings.push(`${path.relative(ROOT, file)}:${idx + 1} [${pat.name}]`);
        }
      }
      const jwtMatches = line.match(JWT_RE);
      if (jwtMatches) {
        for (const token of jwtMatches) {
          if (esJwtServiceRole(token)) {
            findings.push(`${path.relative(ROOT, file)}:${idx + 1} [SUPABASE_SERVICE_ROLE_JWT]`);
          }
        }
      }
    });
  }
}

if (findings.length > 0) {
  console.error('ERROR SAST: Posibles secretos detectados:');
  findings.forEach((f) => console.error(`  - ${f}`));
  process.exit(1);
}

console.log('OK SAST: 0 secretos hardcodeados en el repositorio.');

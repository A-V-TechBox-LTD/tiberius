// The two example files of the project, read as they are, so the documentation can't differ from them
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import settings from './settings.json';

const read = (name: string) => readFileSync(resolve(process.cwd(), '..', name), 'utf8').trim();
const env = read('.env.example');
const compose = read('docker-compose.yml');
export type Group = keyof typeof settings;

const known = new Set(Object.values(settings).flatMap(g => g.rows.map(r => r.name)));
const missing = [...env.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map(m => m[1]).filter(n => !known.has(n.replace(/CAMERA_\d+_/, 'CAMERA_1_')));
if (missing.length) throw new Error(`Not documented in src/data/settings.json: ${missing.join(', ')}`);

const missingHere = [...compose.matchAll(/^\s+[A-Z0-9_]+: \$\{([A-Z0-9_]+)\}/gm)].map(m => m[1]).filter(n => !known.has(n.replace(/CAMERA_\d+_/, 'CAMERA_1_')));
if (missingHere.length) throw new Error(`In docker-compose.yml, but not documented in src/data/settings.json: ${missingHere.join(', ')}`);

// What Tiberius can't start without: they are in the .env of the Install page
export const needed = ['TIBERIUS_DB_HOST', 'TIBERIUS_DB_USER', 'TIBERIUS_DB_NAME', 'TIBERIUS_DB_PASSWORD', 'TIBERIUS_ENCRYPTION_KEY', 'TIBERIUS_ADMIN_USERNAME', 'TIBERIUS_ADMIN_PASSWORD'];

export const envOf = (groups: Group[]) => groups
	.map(g => env.split('\n').filter(l => settings[g].rows.some(r => r.name === l.match(/^([A-Z0-9_]+)=/)?.[1])).join('\n')).join('\n\n');

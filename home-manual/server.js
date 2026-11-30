// Our Home Manual - tiny shared household app.
// Zero dependencies: only Node built-ins. Data is kept in one JSON file.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PASSCODE = process.env.APP_PASSCODE || 'change-me';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'home.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const COLLECTIONS = ['shopping', 'pantry', 'promises', 'expenses', 'recipes', 'notes'];

function emptyData() {
	const data = { settings: { salary: 0, payday: 1, savingsGoal: 0, savingsSoFar: 0, bills: [] } };
	for (const c of COLLECTIONS) data[c] = [];
	return data;
}

function load() {
	try {
		const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
		const base = emptyData();
		return { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
	} catch {
		return emptyData();
	}
}

let db = load();

function save() {
	fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
	const tmp = DATA_FILE + '.tmp';
	fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
	fs.renameSync(tmp, DATA_FILE);
}

function send(res, status, body) {
	res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
	res.end(JSON.stringify(body));
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		let raw = '';
		req.on('data', (chunk) => {
			raw += chunk;
			if (raw.length > 1e6) { reject(new Error('too large')); req.destroy(); }
		});
		req.on('end', () => {
			try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('bad json')); }
		});
	});
}

function passcodeOk(req) {
	const given = Buffer.from(String(req.headers['x-passcode'] || ''));
	const real = Buffer.from(PASSCODE);
	return given.length === real.length && crypto.timingSafeEqual(given, real);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function serveStatic(req, res) {
	const urlPath = decodeURIComponent(req.url.split('?')[0]);
	const file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
	if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
	fs.readFile(file, (err, content) => {
		if (err) { res.writeHead(404); return res.end('Not found'); }
		res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
		res.end(content);
	});
}

async function handleApi(req, res, parts) {
	if (!passcodeOk(req)) return send(res, 401, { error: 'Wrong passcode' });

	// GET /api/all -> everything
	if (req.method === 'GET' && parts[0] === 'all') return send(res, 200, db);

	// PUT /api/settings
	if (parts[0] === 'settings' && req.method === 'PUT') {
		const body = await readBody(req);
		db.settings = { ...db.settings, ...body };
		save();
		return send(res, 200, db.settings);
	}

	const [collection, id] = parts;
	if (!COLLECTIONS.includes(collection)) return send(res, 404, { error: 'Unknown list' });
	const list = db[collection];

	if (req.method === 'POST' && !id) {
		const body = await readBody(req);
		const item = { ...body, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
		list.push(item);
		save();
		return send(res, 201, item);
	}

	const index = list.findIndex((x) => x.id === id);
	if (index === -1) return send(res, 404, { error: 'Not found' });

	if (req.method === 'PATCH') {
		const body = await readBody(req);
		list[index] = { ...list[index], ...body, id };
		save();
		return send(res, 200, list[index]);
	}
	if (req.method === 'DELETE') {
		list.splice(index, 1);
		save();
		return send(res, 200, { ok: true });
	}
	return send(res, 405, { error: 'Not allowed' });
}

const server = http.createServer(async (req, res) => {
	try {
		const parts = req.url.split('?')[0].split('/').filter(Boolean);
		if (parts[0] === 'api') return await handleApi(req, res, parts.slice(1));
		if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
		serveStatic(req, res);
	} catch (err) {
		send(res, 400, { error: err.message });
	}
});

server.listen(PORT, () => {
	console.log(`Our Home Manual running on http://localhost:${PORT}`);
	if (PASSCODE === 'change-me') console.log('WARNING: set APP_PASSCODE to your own secret passcode.');
});

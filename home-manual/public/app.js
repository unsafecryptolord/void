'use strict';

// ---------- small helpers ----------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const store = {
	get(k) { try { return localStorage.getItem(k); } catch { return null; } },
	set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

function todayStr(d = new Date()) {
	const p = (n) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function parseDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function daysUntil(s) { return Math.round((parseDay(s) - parseDay(todayStr())) / 86400000); }
function niceDate(s) {
	if (!s) return '';
	const n = daysUntil(s);
	if (n === 0) return 'today';
	if (n === 1) return 'tomorrow';
	if (n === -1) return 'yesterday';
	if (n < 0) return `${-n} days ago`;
	if (n < 7) return `in ${n} days`;
	return parseDay(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
// "Milks " -> "milk" so "milk" and "Milk" and "milks" match
function norm(s) { return String(s || '').toLowerCase().trim().replace(/(es|s)$/, ''); }
function sameThing(a, b) {
	const x = norm(a), y = norm(b);
	return x && y && (x === y || x.includes(y) || y.includes(x));
}

// ---------- talking to the server ----------
let data = null;
let tab = store.get('tab') || 'today';
let noteFilter = 'All';

async function api(method, url, body) {
	const res = await fetch('/api/' + url, {
		method,
		headers: { 'Content-Type': 'application/json', 'X-Passcode': store.get('passcode') || '' },
		body: body ? JSON.stringify(body) : undefined,
	});
	if (res.status === 401) { askLogin('That passcode did not work. Try again.'); throw new Error('login'); }
	if (!res.ok) throw new Error((await res.json()).error || 'Something went wrong');
	return res.json();
}
async function refresh() {
	try { data = await api('GET', 'all'); render(); } catch (e) { if (e.message !== 'login') showError(e); }
}
async function change(method, url, body) {
	try { await api(method, url, body); await refresh(); } catch (e) { if (e.message !== 'login') showError(e); }
}
const add = (list, item) => change('POST', list, { ...item, addedBy: me() });
const update = (list, id, fields) => change('PATCH', `${list}/${id}`, fields);
const remove = (list, id, what) => { if (confirm(`Remove "${what}"?`)) change('DELETE', `${list}/${id}`); };

function showError(e) { $('#view').insertAdjacentHTML('afterbegin', `<div class="card bad">Could not reach the app: ${esc(e.message)}. Check the internet and try again.</div>`); }
const me = () => store.get('name') || '';

// ---------- simple pop-up forms ----------
// fields: [{ key, label, type: text|textarea|number|date|select|check, options, value }]
function openForm(title, fields, onSave, saveLabel = 'Save') {
	const form = $('#dialog-form');
	form.innerHTML = `<h2>${esc(title)}</h2>` + fields.map((f) => {
		const v = f.value ?? '';
		if (f.type === 'textarea') return `<label>${esc(f.label)}</label><textarea name="${f.key}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
		if (f.type === 'select') return `<label>${esc(f.label)}</label><select name="${f.key}">${f.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
		if (f.type === 'check') return `<label class="check"><input type="checkbox" name="${f.key}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
		return `<label>${esc(f.label)}</label><input name="${f.key}" type="${f.type || 'text'}" ${f.type === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.required ? 'required' : ''}>`;
	}).join('') + `<div class="dialog-actions"><button type="button" class="plain" id="dlg-cancel">Cancel</button><button type="submit">${esc(saveLabel)}</button></div>`;

	const dlg = $('#dialog');
	$('#dlg-cancel').onclick = () => dlg.close();
	form.onsubmit = (ev) => {
		ev.preventDefault();
		const out = {};
		for (const f of fields) {
			const el = form.elements[f.key];
			out[f.key] = f.type === 'check' ? el.checked : f.type === 'number' ? Number(el.value || 0) : el.value.trim();
		}
		dlg.close();
		onSave(out);
	};
	dlg.showModal();
	form.querySelector('input, textarea')?.focus();
}

function askLogin(message) {
	const fields = [{ key: 'passcode', label: 'Home passcode', type: 'password', required: true }];
	if (!me()) fields.unshift({ key: 'name', label: 'Your first name', required: true, placeholder: 'So we know who added what' });
	openForm(message || 'Welcome home', fields, (v) => {
		if (v.name) store.set('name', v.name);
		store.set('passcode', v.passcode);
		refresh();
	}, 'Open');
}

// ---------- pages ----------
const pages = {};

pages.today = () => {
	const open = data.promises.filter((p) => !p.done);
	const late = open.filter((p) => p.due && daysUntil(p.due) < 0);
	const soon = open.filter((p) => p.due && daysUntil(p.due) >= 0 && daysUntil(p.due) <= 3);
	const expiring = data.pantry.filter((p) => p.useBy && daysUntil(p.useBy) <= 2);
	const pinned = data.notes.filter((n) => n.pinned);
	const m = moneyPlan();
	let h = `<h2>Hello${me() ? ', ' + esc(me()) : ''}</h2><p class="hint">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>`;

	if (late.length) h += `<div class="card bad"><h3>Late promises (${late.length})</h3>${late.map((p) => `<div>${esc(p.what)} <span class="small">was due ${niceDate(p.due)}</span></div>`).join('')}</div>`;
	if (soon.length) h += `<div class="card warn"><h3>Coming up</h3>${soon.map((p) => `<div>${esc(p.what)} <span class="small">${niceDate(p.due)}</span></div>`).join('')}</div>`;
	if (expiring.length) h += `<div class="card warn"><h3>Use these soon</h3>${expiring.map((p) => `<div>${esc(p.name)} <span class="small">use by ${niceDate(p.useBy)}</span></div>`).join('')}</div>`;

	if (m.salary) {
		h += `<div class="card ${m.perDay < 0 ? 'bad' : 'good'}"><h3>Money until payday</h3>
			<div class="big-number">${money(m.left)}</div>
			<div>left to spend for the next <b>${m.daysLeft}</b> day${m.daysLeft === 1 ? "" : "s"}.</div>
			<div>That is about <b>${money(m.perDay)} per day</b>.</div></div>`;
	} else {
		h += `<div class="card"><h3>Money</h3>Set up your pay and bills in the <b>Money</b> tab to see how much you can spend each day.</div>`;
	}

	const toBuy = data.shopping.length;
	h += `<div class="card"><h3>Shopping list</h3>${toBuy ? `${toBuy} thing${toBuy > 1 ? 's' : ''} to buy.` : 'Nothing to buy right now.'}
		<div style="margin-top:8px"><button class="plain tiny" data-go="shopping">Open shopping list</button></div></div>`;

	for (const n of pinned) h += `<div class="card"><span class="tag">${esc(n.category)}</span><h3 style="margin-top:6px">${esc(n.title)}</h3><pre class="body">${esc(n.body)}</pre></div>`;
	if (!late.length && !soon.length && !expiring.length) h += `<div class="card good">No late promises. Nice work.</div>`;
	return h;
};

pages.shopping = () => {
	let h = `<h2>Shopping list</h2><p class="hint">Before buying, the app checks what we already have at home.</p>
		<form id="quick-shop" class="row"><input class="grow" name="name" placeholder="Add something, e.g. milk" autocomplete="off"><button>Add</button></form>`;
	if (!data.shopping.length) h += `<div class="card">The list is empty.</div>`;
	for (const s of data.shopping) {
		const have = data.pantry.filter((p) => sameThing(p.name, s.name) && Number(p.qty) > 0);
		h += `<div class="card ${have.length ? 'warn' : ''}"><div class="row">
			<div class="grow"><b>${esc(s.name)}</b>${s.qty ? ` <span class="small">x ${esc(s.qty)}</span>` : ''}
			${have.length ? `<div>Wait! We already have <b>${have.map((p) => `${esc(p.qty)} ${esc(p.name)} (${esc(p.place)})`).join(', ')}</b> at home.</div>` : ''}
			<div class="small">${s.addedBy ? 'added by ' + esc(s.addedBy) : ''}</div></div>
			<button class="tiny" data-act="bought" data-id="${s.id}">Bought it</button>
			<button class="tiny danger" data-act="del-shop" data-id="${s.id}">Remove</button></div></div>`;
	}
	return h;
};

pages.pantry = () => {
	const places = ['Fridge', 'Freezer', 'Cupboard', 'Bathroom', 'Other'];
	let h = `<h2>What we have at home</h2><p class="hint">Look here before going to the shop. Tap + or - when you use something.</p>
		<button class="wide" data-act="add-pantry">Add something we have</button>`;
	for (const place of places) {
		const items = data.pantry.filter((p) => (p.place || 'Other') === place);
		if (!items.length) continue;
		h += `<h3 style="margin-top:18px">${place}</h3>`;
		for (const p of items) {
			const out = Number(p.qty) <= 0;
			const soon = p.useBy && daysUntil(p.useBy) <= 2;
			h += `<div class="card ${out ? 'bad' : soon ? 'warn' : ''}"><div class="row">
				<div class="grow"><b>${esc(p.name)}</b> <span class="big-number" style="font-size:22px">${esc(p.qty)}</span>
				${p.useBy ? `<div class="small">use by ${niceDate(p.useBy)}</div>` : ''}
				${out ? '<div>We ran out.</div>' : ''}</div>
				<button class="tiny plain" data-act="minus" data-id="${p.id}">-</button>
				<button class="tiny plain" data-act="plus" data-id="${p.id}">+</button>
				${out ? `<button class="tiny" data-act="restock" data-id="${p.id}">Add to shopping</button>` : ''}
				<button class="tiny danger" data-act="del-pantry" data-id="${p.id}">Remove</button></div></div>`;
		}
	}
	if (!data.pantry.length) h += `<div class="card">Nothing here yet. When you tap "Bought it" on the shopping list, it lands here.</div>`;
	return h;
};

pages.promises = () => {
	const list = [...data.promises].sort((a, b) => (a.done - b.done) || String(a.due || '9').localeCompare(String(b.due || '9')));
	let h = `<h2>Promises and reminders</h2><p class="hint">Anything either of us said we would do. No more "I forgot".</p>
		<button class="wide" data-act="add-promise">Add a promise</button>`;
	if (!list.length) h += `<div class="card">No promises yet.</div>`;
	for (const p of list) {
		const late = !p.done && p.due && daysUntil(p.due) < 0;
		h += `<div class="card ${late ? 'bad' : ''}"><div class="row">
			<div class="grow"><b class="${p.done ? 'done' : ''}">${esc(p.what)}</b>
			<div class="small">${p.who ? esc(p.who) + ' promised' : ''}${p.due ? ' - due ' + niceDate(p.due) : ''}</div>
			${p.details ? `<div class="small">${esc(p.details)}</div>` : ''}</div>
			<button class="tiny ${p.done ? 'plain' : ''}" data-act="toggle-promise" data-id="${p.id}">${p.done ? 'Not done' : 'Done'}</button>
			<button class="tiny danger" data-act="del-promise" data-id="${p.id}">Remove</button></div></div>`;
	}
	return h;
};

function moneyPlan() {
	const s = data.settings;
	const now = new Date();
	const clampDay = (y, m) => Math.min(Number(s.payday) || 1, new Date(y, m + 1, 0).getDate());
	let start = new Date(now.getFullYear(), now.getMonth(), clampDay(now.getFullYear(), now.getMonth()));
	if (start > parseDay(todayStr())) start = new Date(now.getFullYear(), now.getMonth() - 1, clampDay(now.getFullYear(), now.getMonth() - 1));
	const next = new Date(start.getFullYear(), start.getMonth() + 1, clampDay(start.getFullYear(), start.getMonth() + 1));
	const startStr = todayStr(start);
	const bills = (s.bills || []).reduce((t, b) => t + (Number(b.amount) || 0), 0);
	const savingsMonthly = Number(s.savingsMonthly) || 0;
	const spending = (Number(s.salary) || 0) - bills - savingsMonthly;
	const spentList = data.expenses.filter((e) => e.date >= startStr).sort((a, b) => b.date.localeCompare(a.date));
	const spent = spentList.reduce((t, e) => t + (Number(e.amount) || 0), 0);
	const left = spending - spent;
	const daysLeft = Math.max(1, daysUntil(todayStr(next)));
	return { salary: Number(s.salary) || 0, bills, savingsMonthly, spending, spent, spentList, left, daysLeft, perDay: left / daysLeft, next };
}

pages.money = () => {
	const s = data.settings;
	const m = moneyPlan();
	const goal = Number(s.savingsGoal) || 0;
	const saved = Number(s.savingsSoFar) || 0;
	const pct = goal ? Math.min(100, Math.round((saved / goal) * 100)) : 0;
	let h = `<h2>Money</h2><p class="hint">The rule: bills and savings come out first, on payday. What is left is for spending.</p>`;

	if (!m.salary) {
		h += `<div class="card warn">Start here: tap <b>Set up pay and bills</b>.</div>`;
	} else {
		h += `<div class="card ${m.left < 0 ? 'bad' : 'good'}"><h3>Left to spend until payday (${m.next.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})</h3>
			<div class="big-number">${money(m.left)}</div>
			<div>About <b>${money(m.perDay)} per day</b> for ${m.daysLeft} day${m.daysLeft === 1 ? "" : "s"}.</div>
			${m.left < 0 ? '<div><b>We are over budget.</b> Only buy what we really need until payday.</div>' : ''}</div>
			<div class="card"><h3>This month's plan</h3>
			<div>Pay: <b>${money(m.salary)}</b></div>
			<div>Bills and loans: <b>- ${money(m.bills)}</b></div>
			<div>Put into savings: <b>- ${money(m.savingsMonthly)}</b></div>
			<div>Spending money: <b>${money(m.spending)}</b></div>
			<div>Already spent: <b>- ${money(m.spent)}</b></div></div>`;
	}
	h += `<button class="wide" data-act="add-expense">I spent money</button>`;

	h += `<div class="card"><h3>Moving abroad fund</h3>
		${goal ? `<div><b>${money(saved)}</b> saved of <b>${money(goal)}</b> (${pct}%)</div><div class="progress" style="margin:8px 0"><div style="width:${pct}%"></div></div>` : '<div>Set a goal in "Set up pay and bills".</div>'}
		<button class="tiny" data-act="add-savings">Add to savings</button></div>`;

	h += `<div class="card"><h3>Bills and loans each month</h3>
		${(s.bills || []).map((b, i) => `<div class="row"><div class="grow">${esc(b.name)}${b.day ? ` <span class="small">on the ${esc(b.day)}</span>` : ''}</div><b>${money(b.amount)}</b>
		<button class="tiny danger" data-act="del-bill" data-i="${i}">Remove</button></div>`).join('') || '<div>No bills added.</div>'}
		<div style="margin-top:8px"><button class="tiny plain" data-act="add-bill">Add a bill or loan</button></div></div>`;

	h += `<button class="wide plain" data-act="setup-money">Set up pay and bills</button>`;

	h += `<h3 style="margin-top:18px">Spent since payday</h3>`;
	h += m.spentList.map((e) => `<div class="card"><div class="row"><div class="grow"><b>${esc(e.what)}</b> <span class="small">${niceDate(e.date)}${e.addedBy ? ' - ' + esc(e.addedBy) : ''}</span></div>
		<b>${money(e.amount)}</b><button class="tiny danger" data-act="del-expense" data-id="${e.id}">Remove</button></div></div>`).join('') || '<div class="card">Nothing spent yet.</div>';
	return h;
};

pages.recipes = () => {
	let h = `<h2>Recipes</h2><p class="hint">Tap "Shop for this" and anything we don't have goes on the shopping list.</p>
		<button class="wide" data-act="add-recipe">Add a recipe</button>`;
	if (!data.recipes.length) h += `<div class="card">No recipes yet.</div>`;
	for (const r of data.recipes) {
		const ingredients = String(r.ingredients || '').split('\n').map((x) => x.trim()).filter(Boolean);
		h += `<div class="card"><h3>${esc(r.name)}</h3>${r.time ? `<div class="small">${esc(r.time)}</div>` : ''}
			<b>You need:</b><ul>${ingredients.map((i) => {
				const have = data.pantry.some((p) => sameThing(p.name, i) && Number(p.qty) > 0);
				return `<li>${esc(i)} ${have ? '<span class="tag">have it</span>' : '<span class="tag warn">need</span>'}</li>`;
			}).join('')}</ul>
			<b>How to make it:</b><pre class="body">${esc(r.steps)}</pre>
			<div class="row" style="margin-top:10px"><button class="tiny" data-act="shop-recipe" data-id="${r.id}">Shop for this</button>
			<button class="tiny plain" data-act="edit-recipe" data-id="${r.id}">Change</button>
			<button class="tiny danger" data-act="del-recipe" data-id="${r.id}">Remove</button></div></div>`;
	}
	return h;
};

const NOTE_TYPES = ['Health and care', 'Hobbies and games', 'How we handle things', 'Other'];
pages.notes = () => {
	let h = `<h2>Notes and guides</h2><p class="hint">Health info, game guides, Lego builds, and the ways we agreed to handle things. Pin a note to show it on Today.</p>
		<button class="wide" data-act="add-note">Add a note</button>
		<div class="filters">${['All', ...NOTE_TYPES].map((c) => `<button class="${noteFilter === c ? '' : 'plain'}" data-act="filter" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
	const list = data.notes.filter((n) => noteFilter === 'All' || n.category === noteFilter);
	if (!list.length) h += `<div class="card">No notes here yet.</div>`;
	for (const n of list) {
		h += `<div class="card"><span class="tag">${esc(n.category)}</span>${n.pinned ? ' <span class="tag warn">pinned</span>' : ''}
			<h3 style="margin-top:6px">${esc(n.title)}</h3><pre class="body">${esc(n.body)}</pre>
			<div class="row" style="margin-top:10px"><button class="tiny plain" data-act="edit-note" data-id="${n.id}">Change</button>
			<button class="tiny danger" data-act="del-note" data-id="${n.id}">Remove</button></div></div>`;
	}
	return h;
};

// ---------- button actions ----------
const find = (list, id) => data[list].find((x) => x.id === id);
const pantryFields = (p = {}) => [
	{ key: 'name', label: 'What is it?', value: p.name, required: true, placeholder: 'e.g. Milk' },
	{ key: 'qty', label: 'How many?', type: 'number', value: p.qty ?? 1 },
	{ key: 'place', label: 'Where is it?', type: 'select', options: ['Fridge', 'Freezer', 'Cupboard', 'Bathroom', 'Other'], value: p.place || 'Fridge' },
	{ key: 'useBy', label: 'Use by (optional)', type: 'date', value: p.useBy },
];
const recipeFields = (r = {}) => [
	{ key: 'name', label: 'Name', value: r.name, required: true },
	{ key: 'time', label: 'How long it takes', value: r.time, placeholder: 'e.g. 30 minutes' },
	{ key: 'ingredients', label: 'Ingredients (one per line)', type: 'textarea', value: r.ingredients },
	{ key: 'steps', label: 'Steps', type: 'textarea', value: r.steps, placeholder: '1. ...\n2. ...' },
];
const noteFields = (n = {}) => [
	{ key: 'title', label: 'Title', value: n.title, required: true },
	{ key: 'category', label: 'Type', type: 'select', options: NOTE_TYPES, value: n.category || (noteFilter !== 'All' ? noteFilter : NOTE_TYPES[0]) },
	{ key: 'body', label: 'Write it down', type: 'textarea', value: n.body },
	{ key: 'pinned', label: 'Show on the Today page', type: 'check', value: n.pinned },
];

async function addToShopping(name, qty) {
	if (data.shopping.some((s) => sameThing(s.name, name))) return false;
	await api('POST', 'shopping', { name, qty: qty || '', addedBy: me() });
	return true;
}

const actions = {
	bought(id) {
		const s = find('shopping', id);
		const existing = data.pantry.find((p) => sameThing(p.name, s.name));
		openForm(`Bought: ${s.name}`, pantryFields({ name: s.name, qty: Number(s.qty) || 1, place: existing?.place }), async (v) => {
			try {
				if (existing) await api('PATCH', `pantry/${existing.id}`, { qty: (Number(existing.qty) || 0) + v.qty, useBy: v.useBy || existing.useBy, place: v.place });
				else await api('POST', 'pantry', { ...v, addedBy: me() });
				await api('DELETE', `shopping/${id}`);
			} finally { refresh(); }
		}, 'Put it away');
	},
	'del-shop': (id) => remove('shopping', id, find('shopping', id).name),
	'add-pantry': () => openForm('Add something we have', pantryFields(), (v) => add('pantry', v)),
	plus: (id) => update('pantry', id, { qty: (Number(find('pantry', id).qty) || 0) + 1 }),
	minus: (id) => update('pantry', id, { qty: Math.max(0, (Number(find('pantry', id).qty) || 0) - 1) }),
	async restock(id) { await addToShopping(find('pantry', id).name); refresh(); },
	'del-pantry': (id) => remove('pantry', id, find('pantry', id).name),

	'add-promise': () => openForm('Add a promise', [
		{ key: 'what', label: 'What was promised?', required: true, placeholder: 'e.g. Book the dentist' },
		{ key: 'who', label: 'Who promised?', value: me() },
		{ key: 'due', label: 'By when?', type: 'date' },
		{ key: 'details', label: 'Extra details (optional)', type: 'textarea' },
	], (v) => add('promises', { ...v, done: false })),
	'toggle-promise': (id) => update('promises', id, { done: !find('promises', id).done }),
	'del-promise': (id) => remove('promises', id, find('promises', id).what),

	'add-expense': () => openForm('I spent money', [
		{ key: 'what', label: 'On what?', required: true, placeholder: 'e.g. Groceries' },
		{ key: 'amount', label: 'How much?', type: 'number', required: true },
		{ key: 'date', label: 'When?', type: 'date', value: todayStr() },
	], (v) => add('expenses', v)),
	'del-expense': (id) => remove('expenses', id, find('expenses', id).what),
	'setup-money': () => {
		const s = data.settings;
		openForm('Pay and savings', [
			{ key: 'salary', label: 'Money that comes in each month (after tax)', type: 'number', value: s.salary },
			{ key: 'payday', label: 'Payday (day of the month, 1 to 31)', type: 'number', value: s.payday },
			{ key: 'savingsMonthly', label: 'Put into savings each payday', type: 'number', value: s.savingsMonthly },
			{ key: 'savingsGoal', label: 'Moving abroad goal (total)', type: 'number', value: s.savingsGoal },
			{ key: 'savingsSoFar', label: 'Saved so far', type: 'number', value: s.savingsSoFar },
		], (v) => change('PUT', 'settings', v));
	},
	'add-savings': () => openForm('Add to savings', [{ key: 'amount', label: 'How much did we put away?', type: 'number', required: true }],
		(v) => change('PUT', 'settings', { savingsSoFar: (Number(data.settings.savingsSoFar) || 0) + v.amount })),
	'add-bill': () => openForm('Add a bill or loan', [
		{ key: 'name', label: 'Name', required: true, placeholder: 'e.g. Car loan' },
		{ key: 'amount', label: 'Amount each month', type: 'number', required: true },
		{ key: 'day', label: 'Day of the month it is paid (optional)', type: 'number' },
	], (v) => change('PUT', 'settings', { bills: [...(data.settings.bills || []), v] })),
	'del-bill': (_, el) => {
		const bills = [...(data.settings.bills || [])];
		const [b] = bills.splice(Number(el.dataset.i), 1);
		if (confirm(`Remove "${b.name}"?`)) change('PUT', 'settings', { bills });
	},

	'add-recipe': () => openForm('Add a recipe', recipeFields(), (v) => add('recipes', v)),
	'edit-recipe': (id) => openForm('Change recipe', recipeFields(find('recipes', id)), (v) => update('recipes', id, v)),
	'del-recipe': (id) => remove('recipes', id, find('recipes', id).name),
	async 'shop-recipe'(id) {
		const r = find('recipes', id);
		const needed = String(r.ingredients || '').split('\n').map((x) => x.trim()).filter(Boolean)
			.filter((i) => !data.pantry.some((p) => sameThing(p.name, i) && Number(p.qty) > 0));
		let added = 0;
		for (const i of needed) if (await addToShopping(i)) added++;
		alert(added ? `Added ${added} thing${added > 1 ? 's' : ''} to the shopping list.` : 'We already have everything (or it is already on the list).');
		refresh();
	},

	'add-note': () => openForm('Add a note', noteFields(), (v) => add('notes', v)),
	'edit-note': (id) => openForm('Change note', noteFields(find('notes', id)), (v) => update('notes', id, v)),
	'del-note': (id) => remove('notes', id, find('notes', id).title),
	filter: (_, el) => { noteFilter = el.dataset.c; render(); },
};

// ---------- wiring ----------
function render() {
	if (!data) return;
	document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
	$('#who').textContent = me();
	$('#view').innerHTML = pages[tab]();
	const quick = $('#quick-shop');
	if (quick) {
		quick.onsubmit = async (ev) => {
			ev.preventDefault();
			const name = quick.elements.name.value.trim();
			if (!name) return;
			const have = data.pantry.filter((p) => sameThing(p.name, name) && Number(p.qty) > 0);
			if (have.length && !confirm(`We already have ${have.map((p) => `${p.qty} ${p.name} in the ${p.place}`).join(', ')}.\n\nAdd it to the list anyway?`)) return;
			add('shopping', { name });
		};
		quick.elements.name.focus();
	}
}

$('#tabs').addEventListener('click', (ev) => {
	const b = ev.target.closest('button[data-tab]');
	if (!b) return;
	tab = b.dataset.tab;
	store.set('tab', tab);
	render();
	window.scrollTo(0, 0);
});
$('#view').addEventListener('click', (ev) => {
	const go = ev.target.closest('[data-go]');
	if (go) { tab = go.dataset.go; store.set('tab', tab); render(); return; }
	const b = ev.target.closest('[data-act]');
	if (b && actions[b.dataset.act]) actions[b.dataset.act](b.dataset.id, b);
});

// Keep both phones in sync: refresh every 20 seconds and whenever the app is opened again.
setInterval(() => {
	const typing = $('#quick-shop')?.elements.name.value;
	if (!$('#dialog').open && !typing && document.visibilityState === 'visible') refresh();
}, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });

if (store.get('passcode')) refresh(); else askLogin();
